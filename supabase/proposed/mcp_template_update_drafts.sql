-- Claude template update drafts: Claude saves an edited copy of an EXISTING product template as a
-- pending draft (kind 'template_update', target_record_id = the template). Opening its link shows the
-- app's Selected Sections review (current vs new); the person ticks what to apply and presses Save.
-- Nothing on product_templates changes here; drafts stay own-row (existing RLS), never deleted.

begin;

alter table public.mcp_drafts drop constraint mcp_drafts_kind_check;
alter table public.mcp_drafts add constraint mcp_drafts_kind_check
  check (kind = any (array['product_template', 'template_price_update', 'template_update', 'brand_price_check', 'quote_picks', 'material_batch']));

alter table public.mcp_drafts drop constraint mcp_drafts_target_check;
alter table public.mcp_drafts add constraint mcp_drafts_target_check
  check (kind not in ('template_price_update', 'template_update') or target_record_id is not null);

commit;

-- Undo (only while no 'template_update' rows exist):
-- begin;
-- alter table public.mcp_drafts drop constraint mcp_drafts_kind_check;
-- alter table public.mcp_drafts add constraint mcp_drafts_kind_check
--   check (kind = any (array['product_template', 'template_price_update', 'brand_price_check', 'quote_picks', 'material_batch']));
-- alter table public.mcp_drafts drop constraint mcp_drafts_target_check;
-- alter table public.mcp_drafts add constraint mcp_drafts_target_check
--   check (kind <> 'template_price_update' or target_record_id is not null);
-- commit;
