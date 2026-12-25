-- =====================================================================================
-- PROPOSED, NOT APPLIED: let Claude save a PRICE UPDATE draft for one existing product.
--
-- In plain words:
--  * Uses the same mcp_drafts table as product drafts. Adds a second kind,
--    'template_price_update', and a column saying which product the new prices are for.
--  * Claude still writes only through mcp_save_draft. No product price changes until a
--    person opens the draft in Smart Setup > Prices Only, reviews old vs new, and saves.
--  * The connector lock (mcp_guard.check_request) does not change.
-- =====================================================================================

begin;

alter table public.mcp_drafts add column if not exists target_record_id uuid
  references public.product_templates(id) on delete cascade;

alter table public.mcp_drafts drop constraint if exists mcp_drafts_kind_check;
alter table public.mcp_drafts add constraint mcp_drafts_kind_check
  check (kind in ('product_template', 'template_price_update'));

-- A price update draft must say which product it is for.
alter table public.mcp_drafts drop constraint if exists mcp_drafts_target_check;
alter table public.mcp_drafts add constraint mcp_drafts_target_check
  check (kind <> 'template_price_update' or target_record_id is not null);

-- Same function, one extra optional input (the product). The old version is replaced.
drop function if exists public.mcp_save_draft(text, text, jsonb, jsonb, uuid, text, uuid);
create function public.mcp_save_draft(
  p_kind text,
  p_title text,
  p_payload jsonb,
  p_check_report jsonb default null,
  p_brand_id uuid default null,
  p_focus text default null,
  p_draft_id uuid default null,
  p_target_record_id uuid default null
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_draft_id is null then
    insert into public.mcp_drafts (kind, title, payload, check_report, brand_id, focus, target_record_id)
    values (p_kind, p_title, p_payload, p_check_report, p_brand_id, p_focus, p_target_record_id)
    returning id into v_id;
  else
    update public.mcp_drafts
       set title = p_title, payload = p_payload, check_report = p_check_report,
           brand_id = p_brand_id, focus = p_focus, target_record_id = p_target_record_id
     where id = p_draft_id and kind = p_kind and status = 'pending'
     returning id into v_id;
    if v_id is null then
      raise exception 'Draft not found, not yours, or no longer pending.';
    end if;
  end if;
  return v_id;
end
$$;

revoke all on function public.mcp_save_draft(text, text, jsonb, jsonb, uuid, text, uuid, uuid) from public, anon;
grant execute on function public.mcp_save_draft(text, text, jsonb, jsonb, uuid, text, uuid, uuid) to authenticated;

notify pgrst, 'reload schema';

commit;

-- UNDO (only if needed): put back the 7-input function, then
--   alter table public.mcp_drafts drop constraint mcp_drafts_target_check;
--   delete is not allowed by RLS, so first mark any price drafts discarded, then
--   alter table public.mcp_drafts drop constraint mcp_drafts_kind_check;
--   alter table public.mcp_drafts add constraint mcp_drafts_kind_check check (kind in ('product_template'));
--   alter table public.mcp_drafts drop column target_record_id;
