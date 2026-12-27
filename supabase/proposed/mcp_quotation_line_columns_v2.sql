-- Claude's quotation edits: also carry origin, supplier, warranty and row layout.
-- Before this, a line duplicated by Claude lost its origin, supplier name, supplier notes, warranty, room name,
-- row height, cell layout and "allow material continuation page", and undo did not restore those columns.
-- Only the list of columns mcp_apply_quotation_edit / mcp_undo_quotation_edit accept changes; no table, data or policy changes.
-- manual_serial is left out on purpose: a copied line should not repeat the original's serial.
create or replace function public.mcp_quotation_line_columns()
returns text[] language sql immutable set search_path = '' as $$
  select array['section_id','sort_order','parent_item_id','item_type','source_template_id','source_component_data',
    'item_code_snapshot','item_name_snapshot','brand_name_snapshot','category_name_snapshot',
    'specified_image_url_snapshot','proposed_image_url_snapshot','specification_snapshot','finish_selections_snapshot',
    'selected_options_snapshot','internal_components_snapshot','model_snapshot','finish_snapshot','size_snapshot',
    'qty','unit_label','unit_price','discount_type','discount_value','net_price','net_total','currency',
    'internal_cost','margin_type','margin_value','is_optional','include_in_total','is_rate_only','line_style','notes',
    'room_name_snapshot','origin_snapshot','warranty_snapshot','supplier_name_snapshot','supplier_notes_snapshot',
    'row_height','cell_layout','allow_material_continuation_page']
$$;
revoke all on function public.mcp_quotation_line_columns() from public, anon;

-- Undo (puts the old list back):
-- create or replace function public.mcp_quotation_line_columns()
-- returns text[] language sql immutable set search_path = '' as $$
--   select array['section_id','sort_order','parent_item_id','item_type','source_template_id','source_component_data',
--     'item_code_snapshot','item_name_snapshot','brand_name_snapshot','category_name_snapshot',
--     'specified_image_url_snapshot','proposed_image_url_snapshot','specification_snapshot','finish_selections_snapshot',
--     'selected_options_snapshot','internal_components_snapshot','model_snapshot','finish_snapshot','size_snapshot',
--     'qty','unit_label','unit_price','discount_type','discount_value','net_price','net_total','currency',
--     'internal_cost','margin_type','margin_value','is_optional','include_in_total','is_rate_only','line_style','notes']
-- $$;
