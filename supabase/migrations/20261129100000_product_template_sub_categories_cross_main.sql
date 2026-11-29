-- product_template_sub_categories: allow extra sub categories from ANY main
-- category of the same brand.
-- Only replaces the validation function. Removed rule: "sub must belong to the
-- template main category" (and the "template must have a main" check that
-- only existed for it). Kept: template exists, the category is a real sub
-- (parent_id not null), same brand as the template, not the primary sub.
-- No table changes.

create or replace function public.pt_sub_categories_validate()
returns trigger
language plpgsql
set search_path = public
as $fn$
declare
  v_template record;
  v_sub record;
begin
  select brand_id, sub_category_id
    into v_template
  from public.product_templates
  where id = new.product_template_id;

  if not found then
    raise exception 'Sub category: template not found.';
  end if;

  select brand_id, parent_id into v_sub
  from public.product_categories
  where id = new.sub_category_id;

  if not found or v_sub.parent_id is null then
    raise exception 'Sub category: must be a sub category, not a main category.';
  end if;

  if v_sub.brand_id <> v_template.brand_id then
    raise exception 'Sub category: must be of the same brand as the template.';
  end if;

  if new.sub_category_id is not distinct from v_template.sub_category_id then
    raise exception 'Sub category: this is already the primary sub category.';
  end if;

  return new;
end;
$fn$;

-- ROLLBACK (run manually; restores the previous function body):
--   create or replace function public.pt_sub_categories_validate()
--   returns trigger
--   language plpgsql
--   set search_path = public
--   as $fn$
--   declare
--     v_template record;
--     v_sub record;
--   begin
--     select brand_id, main_category_id, sub_category_id
--       into v_template
--     from public.product_templates
--     where id = new.product_template_id;
--
--     if not found then
--       raise exception 'Sub category: template not found.';
--     end if;
--
--     if v_template.main_category_id is null then
--       raise exception 'Sub category: choose a main category on the template first.';
--     end if;
--
--     select brand_id, parent_id into v_sub
--     from public.product_categories
--     where id = new.sub_category_id;
--
--     if not found or v_sub.parent_id is null then
--       raise exception 'Sub category: must be a sub category, not a main category.';
--     end if;
--
--     if v_sub.parent_id <> v_template.main_category_id then
--       raise exception 'Sub category: must belong to the template main category.';
--     end if;
--
--     if v_sub.brand_id <> v_template.brand_id then
--       raise exception 'Sub category: must be of the same brand as the template.';
--     end if;
--
--     if new.sub_category_id is not distinct from v_template.sub_category_id then
--       raise exception 'Sub category: this is already the primary sub category.';
--     end if;
--
--     return new;
--   end;
--   $fn$;
