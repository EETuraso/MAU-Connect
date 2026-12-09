-- Apply after 015_student_documents.sql.
begin;

create table if not exists public.student_news (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 3 and 160),
  body text not null check (length(btrim(body)) between 1 and 10000),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists student_news_created_at_idx on public.student_news(created_at desc);
alter table public.student_news enable row level security;
revoke all on public.student_news from anon, authenticated;
grant select on public.student_news to authenticated;

drop policy if exists student_news_read on public.student_news;
create policy student_news_read on public.student_news
  for select to authenticated using (public.is_active());

create or replace function public.manage_student_news(action text, payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  news_id uuid;
  news_title text;
  created public.student_news;
  audit_action text;
begin
  if not public.is_admin() then
    raise exception 'Active administrator access is required';
  end if;
  if jsonb_typeof(payload) is distinct from 'object' then
    raise exception 'Invalid news payload';
  end if;

  if action = 'publish' then
    if jsonb_typeof(payload->'title') is distinct from 'string'
      or length(btrim(payload->>'title')) not between 3 and 160 then
      raise exception 'News titles must be between 3 and 160 characters';
    end if;
    if jsonb_typeof(payload->'body') is distinct from 'string'
      or length(btrim(payload->>'body')) not between 1 and 10000 then
      raise exception 'News content must be between 1 and 10,000 characters';
    end if;
    insert into public.student_news(title, body, created_by)
      values (btrim(payload->>'title'), btrim(payload->>'body'), auth.uid())
      returning * into created;
    news_id := created.id;
    news_title := created.title;
    audit_action := 'student_news_publish';
  elsif action = 'delete' then
    if jsonb_typeof(payload->'id') is distinct from 'string'
      or (payload->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Provide a valid news ID';
    end if;
    delete from public.student_news where id = (payload->>'id')::uuid
      returning id, title into news_id, news_title;
    if not found then
      raise exception 'News item not found';
    end if;
    audit_action := 'student_news_delete';
  else
    raise exception 'Unsupported student news action';
  end if;

  insert into public.audit_log(actor_id, action, details)
    values (auth.uid(), audit_action, jsonb_build_object('id', news_id, 'title', news_title));

  if action = 'publish' then
    return to_jsonb(created) - 'created_by';
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.manage_student_news(text, jsonb) from public, anon;
grant execute on function public.manage_student_news(text, jsonb) to authenticated;

commit;
