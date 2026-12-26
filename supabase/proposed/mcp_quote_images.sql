-- MCP: Claude may add a manual item's picture to an EXISTING quotation (add_custom in preview/apply_quotation_edit).
-- Today a connector token may insert files only into mcp-draft-images. This lets it also insert into quote-images, but ONLY under
--   quotation-items/<quotation id>/claude-<token>/<file>
-- and only for a quotation Claude may edit (mcp_can_edit_quotation: same roles as the app, not confirmed / locked).
-- The connector still can't update or delete any file (mcp_connector_no_update / mcp_connector_no_delete stay as they are).
-- The ordinary quote-images insert rules (record managers, sales coordinator) still apply on top. NOT applied automatically.

drop policy if exists mcp_connector_no_insert on storage.objects;
create policy mcp_connector_no_insert on storage.objects as restrictive for insert to authenticated
  with check (
    not (select mcp_guard.is_connector_token())
    or bucket_id = 'mcp-draft-images'
    or (
      bucket_id = 'quote-images'
      and (storage.foldername(name))[1] = 'quotation-items'
      and (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and (storage.foldername(name))[3] ~ '^claude-[a-z0-9]{6,40}$'
      and public.mcp_can_edit_quotation(((storage.foldername(name))[2])::uuid) is null
    )
  );

-- Check:
-- select polname, pg_get_expr(polwithcheck, polrelid) from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'mcp_connector_no_insert';

-- Undo (back to draft images only):
-- drop policy if exists mcp_connector_no_insert on storage.objects;
-- create policy mcp_connector_no_insert on storage.objects as restrictive for insert to authenticated
--   with check (not (select mcp_guard.is_connector_token()) or bucket_id = 'mcp-draft-images');
