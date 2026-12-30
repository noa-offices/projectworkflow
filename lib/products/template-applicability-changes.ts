import type { AccessoryConditionalConfiguration } from "./accessory-conditional-configuration";
import { LEGACY_BASE_MODEL_GROUP_ID } from "./base-model-pricing-groups";
import type { ProductTemplateDraft } from "./product-template-draft";
import { mapReviewedRule } from "./product-template-draft-accessory-adapter";
import { parseSmartProductJsonImport } from "./smart-product-json-import";
import { createSmartSetupReviewRouting, fixedQuantityCombinationErrors, smartReviewSelectionContract, type SmartReviewAccessoryConfiguration, type SmartReviewRoute } from "./smart-product-review-routing";

/**
 * Option group rules ("which top goes with which cabinet") for a saved product, as small changes in
 * a Claude "changes" draft. Each change is checked with the same parser as product JSON, on a copy
 * of the saved product, and turned into the review route that Save Changes reads. Pure.
 */
export type ApplicabilityPatch = {
  op: "set_applicability";
  group_id: string;
  rules: Array<Record<string, unknown>>;
  role?: "accessory" | "conditional_option" | "companion";
  selection?: "unrestricted" | "exactly_one" | "at_least_one" | "choose_multiple";
};

export function isApplicabilityPatch(value: unknown): value is ApplicabilityPatch {
  if (!value || typeof value !== "object") return false;
  const patch = value as Record<string, unknown>;
  return patch.op === "set_applicability" && typeof patch.group_id === "string" && Array.isArray(patch.rules);
}

/** The saved rules of each option group, in product JSON form (conditionalConfiguration). */
export function savedOptionGroupRules(draft: ProductTemplateDraft, routes: readonly SmartReviewRoute[]) {
  return draft.optionGroups.map((group) => {
    const accessory = routes.find((route) => route.key === `option:${group.id}`)?.accessory ?? null;
    return { id: group.id, name: group.label ?? group.id, ...(accessory ? runtimeConfiguration(accessory) : { role: "accessory", selection: "unrestricted", applicability: [] }) };
  });
}

function runtimeConfiguration(accessory: SmartReviewAccessoryConfiguration): AccessoryConditionalConfiguration {
  return { role: accessory.role, selection: smartReviewSelectionContract(accessory.selection).selection, applicability: accessory.rules.map(mapReviewedRule) };
}

/** Rows each rule points at must exist in the product, and allowed items must be items of this group. */
function missingTargets(draft: ProductTemplateDraft, groupIndex: number, rules: ReadonlyArray<Record<string, unknown>>): string[] {
  const rowsByGroup = new Map<string, Set<string>>();
  const add = (groupId: string | null | undefined, rowId: string) => { if (!groupId) return; const set = rowsByGroup.get(groupId) ?? new Set<string>(); set.add(rowId); rowsByGroup.set(groupId, set); };
  draft.pricing.baseModelRows.forEach((row) => add(row.groupId ?? LEGACY_BASE_MODEL_GROUP_ID, row.id));
  draft.pricing.workstationRows.forEach((row) => add("workstation", row.id));
  draft.pricing.priceMatrices.forEach((matrix) => matrix.rows.forEach((row) => add(matrix.id, row.id)));
  draft.pricing.modularGroups.forEach((group) => [...(group.matrix?.rows ?? []), ...(group.directRows ?? [])].forEach((row) => add(group.id, row.id)));
  draft.optionGroups.forEach((group) => group.items.forEach((item) => add(group.id, item.id)));
  const ownItems = new Set(draft.optionGroups[groupIndex].items.map((item) => item.id));
  const problems: string[] = [];
  rules.forEach((rule, index) => {
    const target = rule.target && typeof rule.target === "object" ? rule.target as Record<string, unknown> : null;
    const groupId = String(target?.group_id ?? rule.base_model_group_id ?? "");
    const rowId = String(target?.row_id ?? rule.base_model_row_id ?? "");
    if (!groupId || !rowId) problems.push(`rule ${index + 1} has no target row`);
    else if (target?.kind === "workstation" ? !rowsByGroup.get("workstation")?.has(rowId) : !rowsByGroup.get(groupId)?.has(rowId)) problems.push(`rule ${index + 1}: no row "${rowId}" in group "${groupId}"`);
    const allowed = Array.isArray(rule.allowed_item_ids) ? rule.allowed_item_ids.map(String) : [];
    const strangers = allowed.filter((id) => !ownItems.has(id));
    if (strangers.length) problems.push(`rule ${index + 1}: ${strangers.join(", ")} are not items of this group`);
  });
  return problems;
}

export type ApplicabilityResult = { groupId: string; conditionalConfiguration: AccessoryConditionalConfiguration; accessory: SmartReviewAccessoryConfiguration };
export type ApplicabilityLine = { key: string; what: string; where: string; current: string | null; new: string | null };

const describe = (configuration: { role: string; selection: string; applicability: unknown[] }) => `${configuration.applicability.length} rule${configuration.applicability.length === 1 ? "" : "s"}, ${configuration.role.replace("_", " ")}, ${configuration.selection.replace("_", " ")}`;

/**
 * Checks each patch on a copy of the draft (the saved product as it opens) and returns the rules it
 * would set, with the route accessory configuration the review saves.
 */
export function planApplicabilityChanges(draft: ProductTemplateDraft, routes: readonly SmartReviewRoute[], patches: readonly ApplicabilityPatch[]): { lines: ApplicabilityLine[]; refused: string[]; results: ApplicabilityResult[] } {
  const lines: ApplicabilityLine[] = [];
  const refused: string[] = [];
  const results: ApplicabilityResult[] = [];
  const saved = savedOptionGroupRules(draft, routes);
  for (const patch of patches) {
    const index = draft.optionGroups.findIndex((group) => group.id === patch.group_id);
    if (index < 0) { refused.push(`set_applicability: no option group "${patch.group_id}".`); continue; }
    const current = saved[index];
    const missing = missingTargets(draft, index, patch.rules);
    if (missing.length) { refused.push(`set_applicability "${patch.group_id}": ${missing.slice(0, 5).join("; ")}.`); continue; }
    const configuration = { role: patch.role ?? current.role, selection: patch.selection ?? current.selection, applicability: patch.rules };
    const copy = structuredClone(draft) as unknown as { optionGroups: Array<Record<string, unknown>> };
    copy.optionGroups[index].conditionalConfiguration = configuration;
    const parsed = parseSmartProductJsonImport(JSON.stringify(copy));
    const prefix = `optionGroups[${index}]`;
    if (parsed.kind !== "valid" || !parsed.validation.draft) {
      const issues = parsed.kind === "validation" ? parsed.validation.errors : [];
      const own = issues.filter((issue) => issue.path.includes(prefix));
      refused.push(`set_applicability "${patch.group_id}": ${(own.length ? own : issues).slice(0, 5).map((issue) => `${issue.path.slice(Math.max(0, issue.path.indexOf(prefix))).replace(prefix, "group")}: ${issue.message}`).join("; ") || "the rules don't pass the product check"}.`);
      continue;
    }
    const checked = parsed.validation.draft.optionGroups[index];
    const accessory = createSmartSetupReviewRouting(parsed.validation.draft).routes.find((route) => route.key === `option:${patch.group_id}`)?.accessory;
    if (!checked?.conditionalConfiguration || !accessory) { refused.push(`set_applicability "${patch.group_id}": the rules could not be read.`); continue; }
    const combination = fixedQuantityCombinationErrors(current.name, accessory.rules);
    if (combination.length) { refused.push(`set_applicability "${patch.group_id}": ${combination.join(" ")}`); continue; }
    results.push({ groupId: patch.group_id, conditionalConfiguration: checked.conditionalConfiguration, accessory });
    lines.push({ key: `rules:${patch.group_id}`, what: "Option group rules", where: `Accessory: ${current.name}`, current: describe(current), new: describe(checked.conditionalConfiguration) });
  }
  return { lines, refused, results };
}
