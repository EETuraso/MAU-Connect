-- Persistent polls for Student Block conversations.
-- Apply after 013_student_chat_upgrades.sql.

begin;

create table if not exists public.student_poll_votes (
  message_id uuid not null references public.student_messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  option_index integer not null,
  voted_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create index if not exists student_poll_votes_message_idx
  on public.student_poll_votes(message_id, option_index);

alter table public.student_poll_votes enable row level security;
revoke all on public.student_poll_votes from public, anon, authenticated;

create or replace function public.student_chat_poll(target_message_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  current_user_id uuid := auth.uid();
  poll_body text;
  poll_json jsonb;
  option_count integer;
  counts jsonb := '[]'::jsonb;
  voted_index integer;
  index_number integer;
  vote_count integer;
begin
  if current_user_id is null or not public.is_active() then
    raise exception 'Not authorized';
  end if;

  select sm.body into poll_body
  from public.student_messages sm
  where sm.id = target_message_id
    and exists (
      select 1 from public.student_chat_members member_row
      where member_row.chat_id = sm.chat_id and member_row.user_id = current_user_id
    );

  if poll_body is null or left(poll_body, 6) <> '[poll]' then
    return null;
  end if;

  begin
    poll_json := substring(poll_body from 7)::jsonb;
  exception when others then
    return null;
  end;

  option_count := jsonb_array_length(coalesce(poll_json->'options', '[]'::jsonb));
  if coalesce(poll_json->>'question', '') = '' or option_count < 2 or option_count > 6 then
    return null;
  end if;

  for index_number in 0..option_count - 1 loop
    select count(*)::int into vote_count
    from public.student_poll_votes vote
    where vote.message_id = target_message_id and vote.option_index = index_number;
    counts := counts || to_jsonb(vote_count);
  end loop;

  select vote.option_index into voted_index
  from public.student_poll_votes vote
  where vote.message_id = target_message_id and vote.user_id = current_user_id;

  return jsonb_build_object(
    'question', poll_json->>'question',
    'options', poll_json->'options',
    'counts', counts,
    'voted_index', voted_index,
    'total', coalesce((select count(*)::int from public.student_poll_votes where message_id = target_message_id), 0)
  );
end;
$$;

create or replace function public.student_chat_poll_vote(target_message_id uuid, target_option_index integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  poll_body text;
  poll_json jsonb;
  option_count integer;
begin
  if current_user_id is null or not public.is_active() then
    raise exception 'Not authorized';
  end if;

  select sm.body into poll_body
  from public.student_messages sm
  where sm.id = target_message_id
    and exists (
      select 1 from public.student_chat_members member_row
      where member_row.chat_id = sm.chat_id and member_row.user_id = current_user_id
    );

  if poll_body is null or left(poll_body, 6) <> '[poll]' then
    raise exception 'Poll not found';
  end if;

  begin
    poll_json := substring(poll_body from 7)::jsonb;
  exception when others then
    raise exception 'Invalid poll';
  end;

  option_count := jsonb_array_length(coalesce(poll_json->'options', '[]'::jsonb));
  if target_option_index < 0 or target_option_index >= option_count then
    raise exception 'Invalid poll option';
  end if;

  insert into public.student_poll_votes(message_id, user_id, option_index)
  values (target_message_id, current_user_id, target_option_index)
  on conflict (message_id, user_id)
  do update set option_index = excluded.option_index, voted_at = now();

  return public.student_chat_poll(target_message_id);
end;
$$;

create or replace function public.student_chat_messages(target_chat_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null or not public.is_active() then
    raise exception 'Not authorized';
  end if;
  if not exists (
    select 1 from public.student_chat_members m
    where m.chat_id = target_chat_id and m.user_id = current_user_id
  ) then
    raise exception 'Chat not found';
  end if;

  return coalesce((
    select jsonb_agg(to_jsonb(message_row) order by message_row.created_at)
    from (
      select
        sm.id,
        sm.chat_id,
        sm.user_id,
        sm.body,
        sm.created_at,
        exists (
          select 1
          from public.student_view_once_views viewed_row
          where viewed_row.message_id = sm.id and viewed_row.user_id = current_user_id
        ) as viewed,
        public.student_chat_poll(sm.id) as poll,
        jsonb_build_object('id', p.id, 'name', p.name, 'username', p.username, 'avatar_url', p.avatar_url) as "user"
      from (
        select base_sm.* from public.student_messages base_sm
        where base_sm.chat_id = target_chat_id
          and not exists (
            select 1 from public.student_message_deletions hidden
            where hidden.message_id = base_sm.id and hidden.user_id = current_user_id
          )
        order by base_sm.created_at desc
        limit 100
      ) sm
      join public.profiles p on p.id = sm.user_id
    ) message_row
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.student_chat_poll(uuid) from public, anon;
revoke all on function public.student_chat_poll_vote(uuid, integer) from public, anon;
revoke all on function public.student_chat_messages(uuid) from public, anon;
grant execute on function public.student_chat_poll(uuid) to authenticated;
grant execute on function public.student_chat_poll_vote(uuid, integer) to authenticated;
grant execute on function public.student_chat_messages(uuid) to authenticated;

commit;
