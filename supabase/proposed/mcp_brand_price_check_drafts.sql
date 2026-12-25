-- =====================================================================================
-- PROPOSED, NOT APPLIED: one more draft type for Claude, a whole-brand price check.
-- In plain words: the drafts table accepts a third kind, 'brand_price_check', which must name its brand.
-- Nothing else changes: same own-rows-only rules, no delete, the connector still only writes through
-- mcp_save_draft and mcp_set_draft_status. Prices change only when a person presses the button in the app.
-- =====================================================================================
begin;
alter table public.mcp_drafts drop constraint if exists mcp_drafts_kind_check;
alter table public.mcp_drafts add constraint mcp_drafts_kind_check
  check (kind = any (array['product_template', 'template_price_update', 'brand_price_check']));
alter table public.mcp_drafts drop constraint if exists mcp_drafts_brand_check;
alter table public.mcp_drafts add constraint mcp_drafts_brand_check
  check (kind <> 'brand_price_check' or brand_id is not null);
commit;

-- CHECK (read only):
-- select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.mcp_drafts'::regclass and conname in ('mcp_drafts_kind_check', 'mcp_drafts_brand_check');

-- UNDO (only when no brand_price_check drafts exist):
-- begin;
-- alter table public.mcp_drafts drop constraint if exists mcp_drafts_brand_check;
-- alter table public.mcp_drafts drop constraint if exists mcp_drafts_kind_check;
-- alter table public.mcp_drafts add constraint mcp_drafts_kind_check check (kind = any (array['product_template', 'template_price_update']));
-- commit;
