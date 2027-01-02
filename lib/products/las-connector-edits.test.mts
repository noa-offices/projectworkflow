import assert from "node:assert/strict";
import test from "node:test";
import { applyTemplateChangePatches, renameReviewRoutes } from "./template-change-patches";
import { optionGroupRuleWarnings } from "./option-group-rule-warnings";

test("rename: an accessory item's display name follows a new label; the reviewed route takes a group's new name", () => {
  const body = { pricing: {}, optionGroups: [{ id: "g", label: "Cables", items: [{ id: "a743", label: "Old", displayName: "Old" }] }] };
  const result = applyTemplateChangePatches(body, [{ op: "set_row_text", row_id: "a743", field: "label", value: "New cable tray" }, { op: "rename_group", group_id: "g", name: "Cable management" }]);
  assert.deepEqual(result.refused, []);
  assert.equal(body.optionGroups[0].items[0].displayName, "New cable tray");
  const routes = [{ sourceId: "g", groupName: "Cables" }, { sourceId: "other", groupName: "Other" }];
  renameReviewRoutes(routes, [{ op: "rename_group", group_id: "g", name: "Cable management" }]);
  assert.deepEqual(routes.map((route) => route.groupName), ["Cable management", "Other"]);
});

test("rule warnings: item and model targets in one group; required items two item-levels down", () => {
  const rule = (kind: string, group_id: string, row_id: string, required = false) => ({ target: { kind, group_id, row_id }, required });
  const warnings = optionGroupRuleWarnings([
    { id: "bar", label: "Bar", conditionalConfiguration: { applicability: [rule("base_model", "m", "b1"), rule("option_item", "tops", "t1")] } },
    { id: "lamp", label: "Lamp", conditionalConfiguration: { applicability: [rule("option_item", "bar", "bar1")] } },
    { id: "support", label: "Support", conditionalConfiguration: { applicability: [rule("option_item", "lamp", "l1", true)] } },
  ]);
  assert.deepEqual(warnings.map((warning) => warning.groupId), ["bar", "support"]);
  assert.deepEqual(optionGroupRuleWarnings([{ id: "ok", conditionalConfiguration: { applicability: [rule("base_model", "m", "b1")] } }]), []);
});
