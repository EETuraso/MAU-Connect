-- Private PDF document sharing for Student Block.
-- Apply after 014_student_polls.sql.

begin;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('student-chat-documents', 'student-chat-documents', false, 10485760, array['application/pdf'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists student_chat_documents_upload on storage.objects;
create policy student_chat_documents_upload on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'student-chat-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active()
  );

drop policy if exists student_chat_documents_read on storage.objects;
create policy student_chat_documents_read on storage.objects
  for select to authenticated
  using (bucket_id = 'student-chat-documents' and public.is_active());

drop policy if exists student_chat_documents_delete on storage.objects;
create policy student_chat_documents_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'student-chat-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active()
  );

commit;
