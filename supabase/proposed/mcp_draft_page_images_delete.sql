-- Lets the app (the person's own session; connector tokens stay blocked by the restrictive
-- policy mcp_connector_no_delete) delete ONLY the price list page pictures (@page-N, file names
-- starting r_QHBhZ2Ut) that Claude uploaded for one of the person's own product drafts, and only
-- once that draft is no longer pending (added or discarded). Row photos and product photos can't
-- be deleted by this policy.
-- Undo: drop policy if exists mcp_draft_page_images_delete_own on storage.objects;
create policy mcp_draft_page_images_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'mcp-draft-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and storage.filename(name) like 'r\_QHBhZ2Ut%'
    and exists (
      select 1 from public.mcp_drafts d
      where d.id::text = (storage.foldername(objects.name))[2]
        and d.created_by = (select auth.uid())
        and d.status <> 'pending'
    )
  );
