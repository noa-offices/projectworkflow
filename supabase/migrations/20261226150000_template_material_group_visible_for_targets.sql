-- "Show only for these variants" on a product's linked material group.
-- Each entry: {"kind": "base_model" | "price_matrix" | "modular" | "workstation", "group_id": "...", "row_id"?: "..."} (no row_id = whole pricing group).
-- Empty (the default) = the group shows for every variant, so existing links are unchanged.
-- Applied to the live project on 2026-12-26 as migration template_material_group_visible_for_targets.
alter table public.product_template_material_groups
  add column if not exists visible_for_targets jsonb not null default '[]'::jsonb;
alter table public.product_template_material_groups
  add constraint product_template_material_groups_visible_for_targets_array
  check (jsonb_typeof(visible_for_targets) = 'array');
