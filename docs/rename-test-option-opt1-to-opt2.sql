-- DRAFT for review. Apply before deploying the new option-number mapping.
-- Run the preview first. Then run the forward transaction by itself.
select id, quotation_no, option_no, title, project_id,
       layout_settings->'quotationBranch' as quotation_branch
from public.quotations
where quotation_no in ('QN-0007-001-OPT1', 'QN-0007-001-OPT2');

begin;

-- The known old mapping already stored option_no = 2. Refuse unexpected
-- pre-existing target values so the rollback can restore the original fields.
do $$
declare
  old_quote public.quotations%rowtype;
begin
  select * into old_quote
  from public.quotations
  where quotation_no = 'QN-0007-001-OPT1'
  for update;

  if found and (
    old_quote.project_id is not null or old_quote.option_no is distinct from 2
    or old_quote.title ~ ' - Option 2$'
    or old_quote.layout_settings #>> '{quotationBranch,branchPath}' = 'QN-0007-001-OPT2'
    or old_quote.layout_settings #> '{quotationBranch,sequence}' = '2'::jsonb
  ) then
    raise exception 'Unexpected test option state. Review the preview before renaming.';
  end if;
end $$;

update public.quotations
set quotation_no = 'QN-0007-001-OPT2',
    option_no = 2,
    title = regexp_replace(title, ' - Option 1$', ' - Option 2'),
    layout_settings = case
      when jsonb_typeof(layout_settings->'quotationBranch') = 'object' then
        jsonb_set(layout_settings, '{quotationBranch}',
          (layout_settings->'quotationBranch')
          || case when layout_settings #>> '{quotationBranch,branchPath}' = 'QN-0007-001-OPT1'
                  then '{"branchPath":"QN-0007-001-OPT2"}'::jsonb else '{}'::jsonb end
          || case when layout_settings #> '{quotationBranch,sequence}' = '1'::jsonb
                  then '{"sequence":2}'::jsonb else '{}'::jsonb end,
          false)
      else layout_settings
    end
where quotation_no = 'QN-0007-001-OPT1' and project_id is null;

select id, quotation_no, option_no, title, project_id,
       layout_settings->'quotationBranch' as quotation_branch
from public.quotations
where quotation_no in ('QN-0007-001-OPT1', 'QN-0007-001-OPT2');

commit;

/*
ROLLBACK ONLY after a successful forward run, before any further edits to
the test option. Run this block separately. The unique index rejects a clash.

begin;

update public.quotations
set quotation_no = 'QN-0007-001-OPT1',
    option_no = 2,
    title = regexp_replace(title, ' - Option 2$', ' - Option 1'),
    layout_settings = case
      when jsonb_typeof(layout_settings->'quotationBranch') = 'object' then
        jsonb_set(layout_settings, '{quotationBranch}',
          (layout_settings->'quotationBranch')
          || case when layout_settings #>> '{quotationBranch,branchPath}' = 'QN-0007-001-OPT2'
                  then '{"branchPath":"QN-0007-001-OPT1"}'::jsonb else '{}'::jsonb end
          || case when layout_settings #> '{quotationBranch,sequence}' = '2'::jsonb
                  then '{"sequence":1}'::jsonb else '{}'::jsonb end,
          false)
      else layout_settings
    end
where quotation_no = 'QN-0007-001-OPT2' and project_id is null and option_no = 2;

select id, quotation_no, option_no, title, project_id,
       layout_settings->'quotationBranch' as quotation_branch
from public.quotations
where quotation_no in ('QN-0007-001-OPT1', 'QN-0007-001-OPT2');

commit;
*/
