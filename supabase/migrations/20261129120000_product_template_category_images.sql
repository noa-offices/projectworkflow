-- product_template_category_images
-- For each sub category of a product template, the template can choose WHICH of
-- its own reference images (the 20 slots) is shown when that sub category is
-- filtered in the Product Library and the quotation picker. No row = the
-- default image, exactly as today. Quotations, snapshots, totals, reports,
-- PDFs, Gallery and NOA never read this table.
-- Safe to run twice.

create table if not exists public.product_template_category_images (
  id uuid primary key default gen_random_uuid(),
  product_template_id uuid not null
    references public.product_templates(id) on delete cascade,
  sub_category_id uuid not null
    references public.product_categories(id) on delete cascade,
  image_slot text not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) default auth.uid(),
  unique (product_template_id, sub_category_id),
  constraint product_template_category_images_slot_check check (image_slot in (
    'proposed_image_url_1','proposed_image_url_2','proposed_image_url_3','proposed_image_url_4','proposed_image_url_5',
    'proposed_image_url_6','proposed_image_url_7','proposed_image_url_8','proposed_image_url_9','proposed_image_url_10',
    'proposed_image_url_11','proposed_image_url_12','proposed_image_url_13','proposed_image_url_14','proposed_image_url_15',
    'proposed_image_url_16','proposed_image_url_17','proposed_image_url_18','proposed_image_url_19','proposed_image_url_20'
  ))
);

-- The unique constraint already indexes (product_template_id, ...).
create index if not exists pt_category_images_sub_idx
on public.product_template_category_images (sub_category_id);

-- Integrity rules (safety net; the save action gives the friendly messages).
-- Caller rights (NOT security definer).
create or replace function public.pt_category_images_validate()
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
    raise exception 'Category image: template not found.';
  end if;

  select brand_id, parent_id into v_sub
  from public.product_categories
  where id = new.sub_category_id;

  if not found or v_sub.parent_id is null then
    raise exception 'Category image: must be a sub category, not a main category.';
  end if;

  if v_sub.brand_id <> v_template.brand_id then
    raise exception 'Category image: sub category must be of the same brand as the template.';
  end if;

  if new.sub_category_id is distinct from v_template.sub_category_id
     and not exists (
       select 1 from public.product_template_sub_categories e
       where e.product_template_id = new.product_template_id
         and e.sub_category_id = new.sub_category_id
     ) then
    raise exception 'Category image: the template is not in this sub category.';
  end if;

  return new;
end;
$fn$;

drop trigger if exists pt_category_images_validate_trg
on public.product_template_category_images;

create trigger pt_category_images_validate_trg
before insert or update on public.product_template_category_images
for each row execute function public.pt_category_images_validate();

-- Replace all category image choices of one template in a single transaction.
-- p_items: [{"sub_category_id": "<uuid>", "image_slot": "proposed_image_url_2"}, ...]
-- Caller rights (NOT security definer): RLS and the trigger still apply.
create or replace function public.replace_product_template_category_images(
  p_template_id uuid,
  p_items jsonb
)
returns void
language plpgsql
set search_path = public
as $fn$
begin
  delete from public.product_template_category_images
  where product_template_id = p_template_id;

  insert into public.product_template_category_images
    (product_template_id, sub_category_id, image_slot)
  select p_template_id, item.sub_category_id, item.image_slot
  from jsonb_to_recordset(coalesce(p_items, '[]'::jsonb))
    as item(sub_category_id uuid, image_slot text);
end;
$fn$;

revoke all on function public.replace_product_template_category_images(uuid, jsonb) from public, anon;
grant execute on function public.replace_product_template_category_images(uuid, jsonb) to authenticated;

-- RLS
alter table public.product_template_category_images enable row level security;

-- Read: same rule as product_templates (the subquery runs under the caller's own RLS).
drop policy if exists pt_category_images_select on public.product_template_category_images;
create policy pt_category_images_select
on public.product_template_category_images
for select to authenticated
using (
  exists (
    select 1 from public.product_templates t
    where t.id = product_template_category_images.product_template_id
  )
);

-- Write: same people as product_template_sub_categories.
drop policy if exists pt_category_images_insert on public.product_template_category_images;
create policy pt_category_images_insert
on public.product_template_category_images
for insert to authenticated
with check (
  public.current_user_can_manage_records()
  or public.current_user_is_sales_coordinator()
);

drop policy if exists pt_category_images_update on public.product_template_category_images;
create policy pt_category_images_update
on public.product_template_category_images
for update to authenticated
using (
  public.current_user_can_manage_records()
  or public.current_user_is_sales_coordinator()
)
with check (
  public.current_user_can_manage_records()
  or public.current_user_is_sales_coordinator()
);

drop policy if exists pt_category_images_delete on public.product_template_category_images;
create policy pt_category_images_delete
on public.product_template_category_images
for delete to authenticated
using (
  public.current_user_can_manage_records()
  or public.current_user_is_sales_coordinator()
);

grant select, insert, update, delete
on public.product_template_category_images to authenticated;

-- ROLLBACK (run manually; drops only the objects created above):
--   drop function if exists public.replace_product_template_category_images(uuid, jsonb);
--   drop table if exists public.product_template_category_images;
--   drop function if exists public.pt_category_images_validate();
