-- Product Management speed fix: check the user's role once per query, not once per row.
-- Same rules as before; only (select ...) is added around each check.
alter policy product_template_material_group_items_select_active on public.product_template_material_group_items
  using ((is_active = true) and (select public.current_user_is_active()));
alter policy product_template_material_group_items_select_managers on public.product_template_material_group_items
  using ((select public.current_user_can_manage_records()));
alter policy sc_product_template_material_group_items_select on public.product_template_material_group_items
  using ((select public.current_user_is_sales_coordinator()));
alter policy product_template_material_group_items_update_managers on public.product_template_material_group_items
  using ((select public.current_user_can_manage_records()))
  with check ((select public.current_user_can_manage_records()));
alter policy sc_product_template_material_group_items_update on public.product_template_material_group_items
  using ((select public.current_user_is_sales_coordinator()))
  with check ((select public.current_user_is_sales_coordinator()));
alter policy product_template_material_group_items_delete_managers on public.product_template_material_group_items
  using ((select public.current_user_can_manage_records()));
alter policy sc_product_template_material_group_items_delete on public.product_template_material_group_items
  using ((select public.current_user_is_sales_coordinator()));
