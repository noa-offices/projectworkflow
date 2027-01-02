import type { SupabaseClient } from "@supabase/supabase-js";
import { validateCommercialDraft } from "../products/product-template-commercial-validation";
import { parseSmartProductJsonImport } from "../products/smart-product-json-import";
import { initialSmartSetupReviewSubgroups, smartSetupDraftApplyCheck } from "../products/smart-setup-apply-gate";
import { smartSetupRootCauses } from "../products/smart-setup-root-causes";
import { accessoryGroupsWithoutApplicability } from "../products/smart-setup-applicability-warnings";
import { optionGroupRuleWarnings } from "../products/option-group-rule-warnings";
import type { SmartSetupRowAccounting } from "../products/smart-setup-row-accounting";
import { MAX_ROWS, trim, unwrap } from "./format";

type Note = { where: string; message: string };

const note = (where: string, message: string): Note => ({ where, message: trim(message) ?? "" });

export async function checkProductJson(client: SupabaseClient, args: { json: string; brand_id?: string; category_id?: string }) {
  const parsed = parseSmartProductJsonImport(args.json);
  const blocking: Note[] = [];
  const warnings: Note[] = [];
  let summary: Record<string, number> | undefined;
  let rowCounts: string[] | undefined;

  if (!("validation" in parsed)) {
    blocking.push(note("json", parsed.message));
  } else {
    if (parsed.repaired?.length) warnings.push(note("json", `The text needed syntax repair: ${parsed.repaired.join(", ")}.`));
    blocking.push(...parsed.validation.errors.map((issue) => note(issue.path, issue.message)));
    warnings.push(...parsed.validation.warnings.map((issue) => note(issue.path, issue.message)));
  }

  const draft = "validation" in parsed && parsed.kind === "valid" ? parsed.validation.draft : null;
  if (draft) {
    // The same checks that disable Apply on the Smart Setup screen, with the default destinations it opens with.
    // Many issues from one wrong destination are reported once, as their root cause.
    const applyCheck = smartSetupDraftApplyCheck(draft);
    const causes = applyCheck.issues.length ? smartSetupRootCauses(applyCheck.draft, applyCheck.plan, initialSmartSetupReviewSubgroups(applyCheck.draft)) : { causes: [], explainedIssueTexts: [] as string[] };
    for (const cause of causes.causes) blocking.push(note("apply root cause", `${cause.text} (${cause.explainedIssueCount} issues; Smart Setup's Fix all does this.)`));
    for (const issue of applyCheck.issues) if (!causes.explainedIssueTexts.includes(issue.text)) blocking.push(note("apply", issue.text));
    for (const group of applyCheck.mapped ? accessoryGroupsWithoutApplicability(applyCheck.mapped) : []) warnings.push(note(`optionGroups / ${group.groupId}`, group.message));
    for (const warning of optionGroupRuleWarnings(draft.optionGroups)) warnings.push(note(`optionGroups / ${warning.groupId}`, warning.message));
    for (const finding of validateCommercialDraft(draft)) {
      const { kind, groupId, rowId, columnId, itemId, field } = finding.location;
      warnings.push(note([kind, groupId, rowId, columnId, itemId, field].filter(Boolean).join(" / "), `${finding.title}: ${finding.message}`));
    }
    const { pricing } = draft;
    summary = {
      workstation_rows: pricing.workstationRows.length,
      base_model_rows: pricing.baseModelRows.length,
      price_matrices: pricing.priceMatrices.length,
      modular_groups: pricing.modularGroups.length,
      option_groups: draft.optionGroups.length,
      material_suggestions: draft.materialSuggestions.length,
      ...(applyCheck.accounting ? { rows_in: applyCheck.accounting.rowsIn, rows_to_template: applyCheck.accounting.rowsToTemplate, rows_skipped: applyCheck.accounting.rowsSkipped } : {}),
    };
    if (applyCheck.accounting) rowCounts = rowCountLines(applyCheck.accounting);

    if (!draft.template.specification?.trim()) warnings.push(note("template.specification", "No template specification. Add the product's main specification; it fills Technical Specification."));
    const subs = draft.subCategories ?? [];
    if (!subs.length) warnings.push(note("subCategories", "No sub categories. Ask the person which sub category is the primary one and which extras also fit (a chair can be both a visitor chair and a pantry chair), using the exact names from list_product_categories for this brand. Put them in subCategories, primary first."));
    else if (args.brand_id) {
      const known = (unwrap(await client.from("product_categories").select("name").eq("brand_id", args.brand_id).eq("is_active", true).not("parent_id", "is", null).limit(1000), "categories") ?? []) as Array<{ name: string }>;
      const names = new Set(known.map((row) => row.name.trim().toLowerCase()));
      for (const sub of subs) if (!names.has(sub.trim().toLowerCase())) warnings.push(note("subCategories", `"${sub}" is not a sub category of this brand. Use an exact name from list_product_categories, or ask the person.`));
    }

    const name = draft.template.templateName?.trim();
    if (!args.brand_id) warnings.push(note("duplicate check", "Skipped: give brand_id to check for an existing product with this name."));
    else if (name) {
      // Escaped so the name is matched literally (case-insensitive), not as a pattern.
      let query = client.from("product_templates").select("id,template_name").eq("brand_id", args.brand_id).ilike("template_name", name.replace(/[\\%_]/g, "\\$&"));
      if (args.category_id) query = query.or(`main_category_id.eq.${args.category_id},sub_category_id.eq.${args.category_id}`);
      const matches = (unwrap(await query.limit(5), "products") ?? []) as Array<{ id: string; template_name: string }>;
      for (const match of matches) warnings.push(note("template.templateName", `A product called "${match.template_name}" already exists for this brand (id ${match.id}).`));
    }
  }

  return {
    status: blocking.length ? "blocked" as const : "ok" as const,
    blocking: blocking.slice(0, MAX_ROWS),
    blocking_total: blocking.length,
    warnings: warnings.slice(0, MAX_ROWS),
    warnings_total: warnings.length,
    summary,
    ...(rowCounts ? { row_counts: rowCounts } : {}),
    saved: false,
  };
}

/** One short line per group: rows in the JSON and rows that Apply puts in the template. */
export function rowCountLines(accounting: SmartSetupRowAccounting): string[] {
  return accounting.groups.map((group) => `${group.groupName} [${group.groupId}] ${group.section} -> ${group.destination}: ${group.rowsIn} in, ${group.rowsToTemplate} to template${group.missingRowIds.length ? ` (LOST: ${group.missingRowIds.slice(0, 5).join(", ")})` : ""}`);
}
