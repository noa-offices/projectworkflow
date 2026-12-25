-- Quotation guide for Claude: the NOA way of building a quotation, kept in the database (the repo is public).
-- Every upload is a new version; the newest one is the guide. Nothing is updated or deleted, so old versions stay as history.
-- Read: staff who can use quotations (the same roles that get the connector's quotation tools). Upload: system owner and admin manager.
-- Connector tokens can only read it.

create table if not exists public.quotation_guides (
  id uuid primary key default gen_random_uuid(),
  version integer not null unique,
  body text not null check (char_length(body) between 200 and 200000),
  source_filename text check (char_length(source_filename) <= 255),
  note text check (char_length(note) <= 300),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

alter table public.quotation_guides enable row level security;
revoke all on public.quotation_guides from anon, authenticated;
grant select, insert on public.quotation_guides to authenticated;

drop policy if exists quotation_guides_read on public.quotation_guides;
create policy quotation_guides_read on public.quotation_guides for select to authenticated
  using (public.current_user_is_active() and public.current_user_role()::text in ('system_owner', 'admin_manager', 'procurement_manager', 'sales_designer', 'sales_coordinator', 'designer'));
drop policy if exists quotation_guides_upload on public.quotation_guides;
create policy quotation_guides_upload on public.quotation_guides for insert to authenticated
  with check (public.current_user_is_active() and public.current_user_role()::text in ('system_owner', 'admin_manager') and created_by = (select auth.uid()));

drop policy if exists mcp_connector_no_insert on public.quotation_guides;
drop policy if exists mcp_connector_no_update on public.quotation_guides;
drop policy if exists mcp_connector_no_delete on public.quotation_guides;
create policy mcp_connector_no_insert on public.quotation_guides as restrictive for insert to authenticated with check (not (select mcp_guard.is_connector_token()));
create policy mcp_connector_no_update on public.quotation_guides as restrictive for update to authenticated using (not (select mcp_guard.is_connector_token())) with check (not (select mcp_guard.is_connector_token()));
create policy mcp_connector_no_delete on public.quotation_guides as restrictive for delete to authenticated using (not (select mcp_guard.is_connector_token()));

-- UNDO (only if the feature is removed): drop table public.quotation_guides;
