-- =====================================================================================
-- PROPOSED, NOT APPLIED: let Claude upload cropped product images for its own drafts.
--
-- In plain words:
--  * A new PRIVATE storage bucket, mcp-draft-images. Only JPEG, PNG or WebP, at most 3 MB each.
--  * A file can only go into  <your user id>/<one of your own pending drafts>/...
--    Nobody else can see it. Nobody can change or delete it (that needs a later admin cleanup).
--  * The connector's storage lock gets ONE exception: it may ADD files to this bucket only.
--    It still cannot add, change or delete files anywhere else, and still cannot change or
--    delete files in this bucket. All database tables stay read-only for it, as today.
--  * The product only gets images when a person opens the draft and presses Save.
-- Undo is at the bottom.
-- =====================================================================================

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mcp-draft-images', 'mcp-draft-images', false, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Read: only your own folder.
drop policy if exists mcp_draft_images_select_own on storage.objects;
create policy mcp_draft_images_select_own on storage.objects for select to authenticated
  using (bucket_id = 'mcp-draft-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Add: only into <your id>/<your own pending draft id>/...
drop policy if exists mcp_draft_images_insert_own on storage.objects;
create policy mcp_draft_images_insert_own on storage.objects for insert to authenticated
  with check (
    bucket_id = 'mcp-draft-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.mcp_drafts d
      where d.id::text = (storage.foldername(name))[2]
        and d.created_by = (select auth.uid())
        and d.status = 'pending'
    )
  );
-- No update or delete policy on purpose.

-- The connector's storage lock: still no adding anywhere, except new files in this one bucket.
drop policy if exists mcp_connector_no_insert on storage.objects;
create policy mcp_connector_no_insert on storage.objects as restrictive for insert to authenticated
  with check (not (select mcp_guard.is_connector_token()) or bucket_id = 'mcp-draft-images');

commit;

-- CHECKS after running (read only):
-- select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'mcp-draft-images';
-- select polname, polcmd, polpermissive from pg_policy where polrelid = 'storage.objects'::regclass and polname like 'mcp_%' order by 1;

-- UNDO (only if needed):
-- begin;
-- drop policy if exists mcp_connector_no_insert on storage.objects;
-- create policy mcp_connector_no_insert on storage.objects as restrictive for insert to authenticated
--   with check (not (select mcp_guard.is_connector_token()));
-- drop policy if exists mcp_draft_images_insert_own on storage.objects;
-- drop policy if exists mcp_draft_images_select_own on storage.objects;
-- -- the bucket and its files can then be removed from the Supabase dashboard (Storage).
-- commit;
