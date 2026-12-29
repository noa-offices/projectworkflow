import assert from "node:assert/strict";
import test from "node:test";
import { evaluateAccessoryConfigurationForModel, parseAccessoryConfigurationGroups, serializeAccessoryConfigurationGroups, type AccessoryApplicabilityTarget } from "./accessory-conditional-configuration";
import { parseAccessoryPricingJson } from "./accessory-pricing-parser";
import { normalizeProductTemplateDraft } from "./product-template-draft";
import { mapDraftOptionGroupsToAccessories } from "./product-template-draft-accessory-adapter";
import { productTemplateFormSmartWorkspace } from "./product-template-form-smart-workspace";
import { createSmartSetupReviewRouting, draftForSmartSetupReviewApply } from "./smart-product-review-routing";
import { applySmartRulesOnlyUpdate, defaultSmartRulesOnlyChoices, planSmartRulesOnlyUpdate } from "./smart-rules-only-update";
import { accessorySuggestedQuantities, nextSuggestedQuantityFills, refreshSuggestedQuantities } from "./suggested-accessory-quantities";
import { planApplicabilityChanges } from "./template-applicability-changes";
import { incomingDraft, snapshot, targetsOf, workspace } from "./testing/universal-screen-rules-fixture";

const bench = (persons: number): AccessoryApplicabilityTarget => ({ kind: "base_model", group_id: "rdesk", row_id: `bench-${persons}` });
const trayGroup = (selection = "unrestricted", extra: Record<string, unknown> = {}) => ({
  id: "trayBench", group_name: "Cable Tray - Bench", group_is_required: false, is_active: true, sort_order: 0,
  items: [{ id: "l77", item_name: "Bench cable tray L77" }, { id: "l97", item_name: "Bench cable tray L97" }],
  conditional_configuration: { role: "accessory", selection, applicability: [2, 4, 6, 8].map((persons) => ({ target: bench(persons), required: false, visible: true, allowed_item_ids: ["l97"], suggested_quantity: persons / 2, ...extra })) },
});
const evaluate = (persons: number, quantities: Record<string, number> = {}, group: unknown = trayGroup()) => evaluateAccessoryConfigurationForModel({
  accessoryGroups: [group], baseModelGroupId: null, baseModelRowId: null, selectedModelTarget: bench(persons), selectedQuantitiesByGroupId: { trayBench: quantities },
}).groups[0]!;

test("an optional rule's suggested quantity is offered per allowed item, without selecting it", () => {
  const evaluation = evaluate(8);
  assert.deepEqual(evaluation.suggestedQuantities, { l97: 4 });
  assert.deepEqual(evaluation.selectedItemIds, []);
  assert.equal(evaluation.fixedQuantity, null);
  assert.equal(evaluation.valid, true);
  assert.deepEqual(evaluate(4).suggestedQuantities, { l97: 2 });
});

test("any quantity is valid: the suggestion never becomes a requirement", () => {
  for (const quantity of [1, 3, 4, 9]) assert.equal(evaluate(8, { l97: quantity }).valid, true, `quantity ${quantity}`);
});

test("Exactly One with a suggested quantity accepts any quantity of the one chosen item", () => {
  const modesty = trayGroup("exactly_one");
  assert.equal(evaluate(6, { l97: 3 }, modesty).valid, true);
  assert.equal(evaluate(6, { l97: 1 }, modesty).valid, true);
  // Without a suggestion Exactly One still means one unit.
  const plain = { ...modesty, conditional_configuration: { ...modesty.conditional_configuration, applicability: modesty.conditional_configuration.applicability.map(({ suggested_quantity: _ignored, ...rule }) => rule) } };
  assert.equal(evaluate(6, { l97: 3 }, plain).validationCode, "invalid_exact_quantity");
});

test("the rule check refuses a bad suggested quantity or one next to a fixed quantity", () => {
  const codes = (extra: Record<string, unknown>) => parseAccessoryConfigurationGroups([trayGroup("unrestricted", extra)]).issues.map((issue) => issue.code);
  assert.ok(codes({ suggested_quantity: 0 }).includes("invalid_suggested_quantity"));
  assert.ok(codes({ suggested_quantity: 1.5 }).includes("invalid_suggested_quantity"));
  assert.ok(codes({ fixed_quantity: 2 }).includes("conflicting_suggested_quantity"));
  assert.deepEqual(codes({}), []);
});

test("ticking fills the suggestion; a model change moves an untouched fill, never one the user changed", () => {
  let fills = nextSuggestedQuantityFills({}, ["l77", "l97"], "l97", 4, false, true);
  let quantities: Record<string, number> = { l97: 4 };
  assert.deepEqual(fills, { l97: 4 });
  // 8 persons -> 6 persons: untouched, so it follows.
  let result = refreshSuggestedQuantities(quantities, fills, accessorySuggestedQuantities([evaluate(6)]));
  assert.deepEqual([result.quantities, result.fills, result.changed], [{ l97: 3 }, { l97: 3 }, true]);
  ({ quantities, fills } = result);
  assert.equal(refreshSuggestedQuantities(quantities, fills, accessorySuggestedQuantities([evaluate(6)])).changed, false);
  // The user types 5: it is theirs now.
  quantities = { l97: 5 };
  fills = nextSuggestedQuantityFills(fills, ["l77", "l97"], "l97", 5, false, false);
  result = refreshSuggestedQuantities(quantities, fills, accessorySuggestedQuantities([evaluate(2)]));
  assert.deepEqual(result.quantities, { l97: 5 });
  // An untick drops the fill too.
  assert.deepEqual(nextSuggestedQuantityFills({ l97: 4 }, ["l77", "l97"], "l97", 0, false, false), {});
  // A fill whose quantity changed outside the field (for example a reload) is dropped, not followed.
  assert.deepEqual(refreshSuggestedQuantities({ l97: 2 }, { l97: 4 }, { l97: 3 }), { quantities: { l97: 2 }, fills: {}, changed: true });
});

test("hidden groups offer no suggestion", () => {
  assert.deepEqual(accessorySuggestedQuantities([{ visible: false, suggestedQuantities: { l97: 4 } }]), {});
});

// --- Save paths: the field must survive every way rules are written. ---

const BARCOVER = "us-og-barcover";
const savedBarcover = (groups: Array<Record<string, unknown>>) => groups.find((group) => group.id === BARCOVER) as { conditional_configuration: { applicability: Array<Record<string, unknown>> } };

test("template form: open -> Save keeps suggested_quantity (editor serialiser and server parser)", () => {
  const saved = JSON.parse(snapshot.accessory_pricing) as Array<Record<string, unknown>>;
  savedBarcover(saved).conditional_configuration.applicability.forEach((rule) => { rule.suggested_quantity = 2; });
  // The editor serialises with these two, then the server parses the hidden field.
  const editorValue = JSON.stringify(serializeAccessoryConfigurationGroups(parseAccessoryConfigurationGroups(saved).groups));
  const variant = JSON.parse(snapshot.variant_pricing);
  const category = JSON.parse(snapshot.category_pricing);
  const persisted = parseAccessoryPricingJson(editorValue, variant, category) as Array<Record<string, unknown>>;
  assert.deepEqual(savedBarcover(persisted).conditional_configuration.applicability.map((rule) => rule.suggested_quantity), [2, 2, 2, 2]);
});

test("Smart Setup Save Changes: saved -> workspace -> save keeps suggested_quantity", () => {
  const saved = JSON.parse(snapshot.accessory_pricing) as Array<Record<string, unknown>>;
  savedBarcover(saved).conditional_configuration.applicability.forEach((rule) => { rule.suggested_quantity = 3; });
  const current = productTemplateFormSmartWorkspace({ ...snapshot, accessory_pricing: JSON.stringify(saved) });
  const groups = mapDraftOptionGroupsToAccessories(draftForSmartSetupReviewApply(current.draft, current.plan), current.plan).groups as unknown as Array<Record<string, unknown>>;
  assert.deepEqual(savedBarcover(groups).conditional_configuration.applicability.map((rule) => rule.suggested_quantity), [3, 3, 3, 3]);
});

test("product JSON import keeps suggested_quantity from the JSON to the saved rules", () => {
  const draft = incomingDraft();
  draft.optionGroups[3]!.conditionalConfiguration!.applicability.forEach((rule) => { rule.suggested_quantity = 2; });
  const normalized = normalizeProductTemplateDraft(JSON.parse(JSON.stringify(draft)));
  assert.equal(normalized.valid, true);
  const plan = createSmartSetupReviewRouting(normalized.draft!);
  assert.deepEqual(plan.routes.find((route) => route.key === `option:${BARCOVER}`)?.accessory?.rules.map((rule) => rule.suggestedQuantity), [2, 2, 2, 2]);
  const groups = mapDraftOptionGroupsToAccessories(normalized.draft!, plan).groups as unknown as Array<Record<string, unknown>>;
  assert.deepEqual(savedBarcover(groups).conditional_configuration.applicability.map((rule) => rule.suggested_quantity), [2, 2, 2, 2]);
  // A product JSON with both fields is refused.
  draft.optionGroups[3]!.conditionalConfiguration!.applicability[0]!.fixed_quantity = 1;
  assert.equal(normalizeProductTemplateDraft(JSON.parse(JSON.stringify(draft))).valid, false);
});

test("Add More JSON rules update sees a new suggested quantity as a change and saves it", () => {
  const incoming = incomingDraft();
  incoming.optionGroups[3]!.conditionalConfiguration!.applicability.forEach((rule) => { rule.suggested_quantity = 2; });
  const current = workspace();
  const report = planSmartRulesOnlyUpdate(current.draft, current.plan, incoming, { "us-og-front-stirrups": "us-og-front-stirrups-880" });
  assert.ok(report.changes.some((item) => item.targetKey === `option:${BARCOVER}`), "bar cover group is reported as changed");
  const change = report.changes.find((item) => item.targetKey === `option:${BARCOVER}`)!;
  const choices = Object.fromEntries(Object.entries(defaultSmartRulesOnlyChoices(report)).filter(([key]) => key === change.key));
  const result = applySmartRulesOnlyUpdate(current.draft, current.plan, incoming, choices, { "us-og-front-stirrups": "us-og-front-stirrups-880" });
  assert.deepEqual(result.errors, []);
  const groups = mapDraftOptionGroupsToAccessories(draftForSmartSetupReviewApply(result.workspace!.draft, result.workspace!.plan), result.workspace!.plan).groups as unknown as Array<Record<string, unknown>>;
  assert.deepEqual(savedBarcover(groups).conditional_configuration.applicability.map((rule) => rule.suggested_quantity), [2, 2, 2, 2]);
});

test("Claude connector set_applicability keeps suggested_quantity", () => {
  const current = workspace();
  const rules = targetsOf("us-m-uph-front-1bar").map((target) => ({ target, required: false, visible: true, allowed_item_ids: ["us-cov-900"], suggested_quantity: 4 }));
  const planned = planApplicabilityChanges(current.draft, current.plan.routes, [{ op: "set_applicability", group_id: BARCOVER, rules }]);
  assert.deepEqual(planned.refused, []);
  assert.deepEqual(planned.results[0]!.conditionalConfiguration.applicability.map((rule) => rule.suggested_quantity), [4, 4, 4, 4]);
  assert.deepEqual(planned.results[0]!.accessory.rules.map((rule) => rule.suggestedQuantity), [4, 4, 4, 4]);
  const refused = planApplicabilityChanges(current.draft, current.plan.routes, [{ op: "set_applicability", group_id: BARCOVER, rules: rules.map((rule) => ({ ...rule, suggested_quantity: 0 })) }]);
  assert.equal(refused.results.length, 0);
});
