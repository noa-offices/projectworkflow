-- product_categories: hero image LINK.
-- A category (main or sub) can link to one reference image of a product
-- template: template id + image slot name. Nothing is copied; the image path is
-- read from the template, so the hero follows the image. Deleting the template
-- clears the link. No policy change: the existing product_categories update
-- policy (current_user_can_manage_records) covers the new columns. The app
-- only lets system_owner, admin_manager and procurement_manager set it.
-- Safe to run twice.

alter table public.product_categories
  add column if not exists hero_template_id uuid
    references public.product_templates(id) on delete set null,
  add column if not exists hero_image_slot text;

alter table public.product_categories
  drop constraint if exists product_categories_hero_slot_check;

alter table public.product_categories
  add constraint product_categories_hero_slot_check
  check (
    (hero_template_id is null and hero_image_slot is null)
    or (hero_template_id is not null and hero_image_slot in (
      'default_image_url','reference_image_url',
      'proposed_image_url_1','proposed_image_url_2','proposed_image_url_3','proposed_image_url_4','proposed_image_url_5',
      'proposed_image_url_6','proposed_image_url_7','proposed_image_url_8','proposed_image_url_9','proposed_image_url_10',
      'proposed_image_url_11','proposed_image_url_12','proposed_image_url_13','proposed_image_url_14','proposed_image_url_15',
      'proposed_image_url_16','proposed_image_url_17','proposed_image_url_18','proposed_image_url_19','proposed_image_url_20'
    ))
  );

-- ROLLBACK (run manually; drops only the two new columns and the constraint):
--   alter table public.product_categories drop constraint if exists product_categories_hero_slot_check;
--   alter table public.product_categories drop column if exists hero_image_slot, drop column if exists hero_template_id;
