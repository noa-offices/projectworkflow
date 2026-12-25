-- Phase 2 step 2: Claude saves its quotation picks as a draft (kind quote_picks). Nothing else changes.
-- The person opens the draft in the app, chooses one of their quotations and presses "Add to this quotation";
-- the app then adds the sections and products with its own normal actions, as that person.
alter table public.mcp_drafts drop constraint if exists mcp_drafts_kind_check;
alter table public.mcp_drafts add constraint mcp_drafts_kind_check
  check (kind = any (array['product_template', 'template_price_update', 'brand_price_check', 'quote_picks']));

-- UNDO: delete no rows; put the old check back only when no quote_picks draft exists:
--   alter table public.mcp_drafts drop constraint mcp_drafts_kind_check;
--   alter table public.mcp_drafts add constraint mcp_drafts_kind_check check (kind = any (array['product_template', 'template_price_update', 'brand_price_check']));
