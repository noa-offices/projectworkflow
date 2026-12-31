/**
 * A pending "changes" template update draft applied in memory to the saved pricing (database shape), so
 * simulate_configuration can try the draft before the person presses Save Changes. Rules go through the
 * same check and conversion as the app (planApplicabilityChanges, then the reviewed accessory configuration
 * that Apply saves). Row changes are put on the matching saved row. Pure; nothing is saved.
 */
import { allowUnlistedItems } from "./accessory-conditional-configuration-ui-state";
import type { ProductTemplateDraft } from "./product-template-draft";
import { reviewedConfiguration } from "./product-template-draft-accessory-adapter";
import { smartReviewSelectionContract, type SmartReviewRoute } from "./smart-product-review-routing";
import { isApplicabilityPatch, planApplicabilityChanges } from "./template-applicability-changes";
import { isRowChangePatch, type TemplateChangePatch } from "./template-change-patches";
import { readPriceComponents } from "./price-components";
import { readWidthCheck } from "./cabinet-width-check";

type Json = Record<string, unknown>;
export type SavedPricing = { variant_pricing?: unknown; category_pricing?: unknown; accessory_pricing?: unknown; desking_size_pricing?: unknown };
const COLUMNS = ["variant_pricing", "category_pricing", "accessory_pricing", "desking_size_pricing"] as const;
const isObject = (value: unknown): value is Json => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Every object with this id in the saved pricing; `group` when it holds items. */
function findById(pricing: SavedPricing, id: string) {
  const found: Array<{ node: Json; group: boolean }> = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!isObject(value)) return;
    if (value.id === id) found.push({ node: value, group: Array.isArray(value.items) });
    for (const [key, child] of Object.entries(value)) if (key !== "conditional_configuration" && (Array.isArray(child) || isObject(child))) visit(child);
  };
  COLUMNS.forEach((column) => visit(pricing[column]));
  return found;
}

export function applyChangesToSavedPricing(saved: SavedPricing, workspace: { draft: ProductTemplateDraft; plan: { routes: readonly SmartReviewRoute[] } }, patches: readonly TemplateChangePatch[]) {
  const pricing = structuredClone(saved) as SavedPricing;
  const used: string[] = [];
  const leftOut: string[] = [];
  for (const patch of patches.filter(isRowChangePatch)) {
    if (patch.op === "rename_group") {
      const groups = findById(pricing, patch.group_id).filter((entry) => entry.group);
      if (groups.length !== 1) { leftOut.push(`rename_group ${patch.group_id}: no single saved group with this id.`); continue; }
      groups[0].node.group_name = patch.name;
      used.push(`rename_group ${patch.group_id}`);
      continue;
    }
    if (patch.op === "set_width_check") {
      // Checked by applyTemplateChangePatches when the draft was saved; put on the saved accessory group as Save Changes does.
      const group = (Array.isArray(pricing.accessory_pricing) ? pricing.accessory_pricing as Json[] : []).find((entry) => entry.id === patch.group_id);
      if (!group) { leftOut.push(`set_width_check ${patch.group_id}: no saved accessory group with this id.`); continue; }
      const check = patch.width_check ? readWidthCheck(patch.width_check) : null;
      if (check) group.width_check = check; else delete group.width_check;
      used.push(`set_width_check ${patch.group_id}`);
      continue;
    }
    const rows = findById(pricing, patch.row_id).filter((entry) => !entry.group);
    if (rows.length !== 1) { leftOut.push(`${patch.op} ${patch.row_id}: ${rows.length ? "the id is used by more than one row" : "no saved row with this id"}.`); continue; }
    const row = rows[0].node;
    if (patch.op === "set_price") {
      if (patch.column_id) {
        if (!isObject(row.prices) || !(patch.column_id in row.prices)) { leftOut.push(`set_price ${patch.row_id}: no price column ${patch.column_id}.`); continue; }
        (row.prices as Json)[patch.column_id] = patch.price;
      } else if ("default_price" in row && !("price" in row)) row.default_price = patch.price;
      else row.price = patch.price;
    } else if (patch.op === "set_row_active") {
      row.is_active = patch.active;
    } else if (patch.op === "set_supplier_code") {
      row.supplier_price_list_code = patch.code.trim();
      if ("base_supplier_price_list_code" in row) row.base_supplier_price_list_code = patch.code.trim();
    } else if (patch.op === "set_price_components") {
      const parts = readPriceComponents(patch.parts);
      if (parts.kind === "invalid") { leftOut.push(`set_price_components ${patch.row_id}: ${parts.reason}`); continue; }
      if (parts.kind === "parts") row.price_components = parts.parts.map((part) => ({ code: part.code, quantity: part.quantity }));
      else delete row.price_components;
    } else if (patch.op === "set_row_text") {
      if (patch.field === "specification") row.specification = patch.value;
      else if (patch.field === "displayName") row["item_name" in row ? "item_name" : "display_name"] = patch.value;
      else row["label" in row ? "label" : "variant_name"] = patch.value;
    }
    used.push(`${patch.op} ${patch.row_id}`);
  }
  const rulePatches = patches.filter(isApplicabilityPatch);
  if (rulePatches.length) {
    const plan = planApplicabilityChanges(workspace.draft, workspace.plan.routes, rulePatches);
    leftOut.push(...plan.refused);
    const groups = Array.isArray(pricing.accessory_pricing) ? pricing.accessory_pricing as Json[] : [];
    for (const result of plan.results) {
      const group = groups.find((entry) => entry.id === result.groupId);
      if (!group) { leftOut.push(`set_applicability ${result.groupId}: no saved accessory group with this id.`); continue; }
      // The configuration Apply saves for a reviewed accessory group (none for a plain optional group).
      const configuration = reviewedConfiguration({ accessory: result.accessory } as never);
      const itemIds = (Array.isArray(group.items) ? group.items as Json[] : []).map((item) => String(item.id ?? ""));
      group.group_is_required = smartReviewSelectionContract(result.accessory.selection).required;
      if (configuration) group.conditional_configuration = { ...configuration, applicability: allowUnlistedItems(configuration.applicability, itemIds) };
      else delete group.conditional_configuration;
      used.push(`set_applicability ${result.groupId}`);
    }
  }
  const productChanges = patches.filter((patch) => !isRowChangePatch(patch) && !isApplicabilityPatch(patch)).length;
  if (productChanges) leftOut.push(`${productChanges} sub category or photo change${productChanges === 1 ? "" : "s"}: not part of the configurator.`);
  return { pricing, used, leftOut };
}
