import assert from "node:assert/strict";
import test from "node:test";
import { materialGroupVisibilityChoices } from "./material-group-visibility-choices";
import {
  accessoryVisibilitySelections,
  finishRowsForVisibleLinks,
  materialGroupLinkClash,
  materialGroupTargetsOverlap,
  materialGroupVisibilitySelectionsFromRecipe,
  isMaterialGroupVisibleFor,
  materialGroupVisibilityLabels,
  normalizeMaterialGroupVisibilityTargets,
  visibleMaterialGroupLinks,
} from "./material-group-visibility";

const bench = [
  { kind: "price_matrix", group_id: "dune-2seats" },
  { kind: "price_matrix", group_id: "dune-4seats" },
];

test("empty setting shows the group for every variant (existing links unchanged)", () => {
  assert.equal(isMaterialGroupVisibleFor([], [{ kind: "price_matrix", group_id: "dune-manager", row_id: "r1" }]), true);
  assert.equal(isMaterialGroupVisibleFor(undefined, [{ kind: "price_matrix", group_id: "dune-manager" }]), true);
  assert.equal(isMaterialGroupVisibleFor(null, []), true);
});

test("whole-group targets: shows for bench groups only", () => {
  assert.equal(isMaterialGroupVisibleFor(bench, [{ kind: "price_matrix", group_id: "dune-2seats", row_id: "x" }]), true);
  assert.equal(isMaterialGroupVisibleFor(bench, [{ kind: "price_matrix", group_id: "dune-4seats" }]), true);
  assert.equal(isMaterialGroupVisibleFor(bench, [{ kind: "price_matrix", group_id: "dune-manager", row_id: "x" }]), false);
  assert.equal(isMaterialGroupVisibleFor(bench, [{ kind: "base_model", group_id: "dune-2seats" }]), false, "kind must match");
});

test("nothing chosen yet: shows", () => {
  assert.equal(isMaterialGroupVisibleFor(bench, []), true);
});

test("row targets match their row, and still show while no row is picked in that group", () => {
  const targets = [{ kind: "price_matrix", group_id: "g", row_id: "r1" }];
  assert.equal(isMaterialGroupVisibleFor(targets, [{ kind: "price_matrix", group_id: "g", row_id: "r1" }]), true);
  assert.equal(isMaterialGroupVisibleFor(targets, [{ kind: "price_matrix", group_id: "g", row_id: "r2" }]), false);
  assert.equal(isMaterialGroupVisibleFor(targets, [{ kind: "price_matrix", group_id: "g", row_id: null }]), true);
});

test("normalize drops malformed entries, duplicates and rows covered by their whole group; accepts JSON text", () => {
  assert.deepEqual(normalizeMaterialGroupVisibilityTargets(JSON.stringify([
    { kind: "price_matrix", group_id: "g" },
    { kind: "price_matrix", group_id: "g", row_id: "r1" },
    { kind: "price_matrix", group_id: "g" },
    { kind: "option_item", group_id: "x" },
    { kind: "modular" },
    "junk",
    { kind: "workstation", group_id: " w ", row_id: " s1 " },
  ])), [{ kind: "price_matrix", group_id: "g" }, { kind: "workstation", group_id: "w", row_id: "s1" }]);
  assert.deepEqual(normalizeMaterialGroupVisibilityTargets("not json"), []);
  assert.deepEqual(normalizeMaterialGroupVisibilityTargets({}), []);
});

test("hidden groups' finishes are removed; other links, library and custom finishes stay", () => {
  const links = [{ id: "wood", visible_for_targets: [] }, { id: "screen", visible_for_targets: bench }];
  const rows = [
    { id: "1", product_template_material_group_id: "wood" },
    { id: "2", product_template_material_group_id: "screen" },
    { id: "3" },
    { id: "4", product_template_material_group_id: "other-product-link" },
  ];
  const manager = [{ kind: "price_matrix" as const, group_id: "dune-manager", row_id: "r" }];
  assert.deepEqual(finishRowsForVisibleLinks(rows, links, manager).map((row) => row.id), ["1", "3", "4"]);
  const benchChoice = [{ kind: "price_matrix" as const, group_id: "dune-6seats" }, { kind: "price_matrix" as const, group_id: "dune-2seats" }];
  assert.deepEqual(finishRowsForVisibleLinks(rows, links, benchChoice).map((row) => row.id), ["1", "2", "3", "4"]);
  assert.deepEqual(visibleMaterialGroupLinks(links, manager).map((link) => link.id), ["wood"]);
});

test("labels name the group, and the row for row targets", () => {
  const groups = { price_matrix: [{ id: "g", group_name: "DUNE Meeting Table", items: [{ id: "r1", variant_name: "White Top" }] }] };
  assert.deepEqual(materialGroupVisibilityLabels([{ kind: "price_matrix", group_id: "g" }, { kind: "price_matrix", group_id: "g2", row_id: "r1" }], groups), ["DUNE Meeting Table", "Unavailable variant group / Unavailable row"]);
  assert.deepEqual(materialGroupVisibilityLabels([{ kind: "price_matrix", group_id: "g", row_id: "r1" }], groups), ["DUNE Meeting Table / White Top"]);
});

// Universal Cabinets: Structure for door cabinets, Structure (3 colours) for D35 open cabinets, frame colour only with glass doors.
const accessories = [
  { id: "glass-doors", group_name: "Glass Doors - Satin with Frame", items: [{ id: "gd-low", item_name: "Glass door low" }, { id: "gd-full", item_name: "Glass door full" }] },
  { id: "wood-doors", group_name: "Wood Doors - Low", items: [{ id: "wd-low", item_name: "Wood door low" }] },
];

test("an accessory target shows the link only once one of those accessories is picked", () => {
  const frame = [{ kind: "accessory", group_id: "glass-doors" }];
  const cabinet = { kind: "price_matrix" as const, group_id: "h81", row_id: "2-doors" };
  assert.equal(isMaterialGroupVisibleFor(frame, [cabinet]), false);
  assert.equal(isMaterialGroupVisibleFor(frame, [cabinet, ...accessoryVisibilitySelections(accessories, { "wd-low": 2 })]), false);
  assert.equal(isMaterialGroupVisibleFor(frame, [cabinet, ...accessoryVisibilitySelections(accessories, { "gd-full": 1 })]), true);
  assert.equal(isMaterialGroupVisibleFor(frame, [cabinet, ...accessoryVisibilitySelections(accessories, { "gd-full": 0 })]), false);
  assert.deepEqual(
    materialGroupVisibilitySelectionsFromRecipe({ category_group_id: "h81", category_row_id: "2-doors", pricing_accessory_quantities: { "gd-low": 1 } }, accessories),
    [cabinet, { kind: "accessory", group_id: "glass-doors", row_id: "gd-low" }],
  );
});

test("accessory groups are offered as choices, with their accessories as rows", () => {
  const choices = materialGroupVisibilityChoices({ accessory_pricing: accessories });
  assert.deepEqual(choices.map((choice) => [choice.kind, choice.groupName, choice.rows.map((row) => row.name)]), [
    ["accessory", "Glass Doors - Satin with Frame", ["Glass door low", "Glass door full"]],
    ["accessory", "Wood Doors - Low", ["Wood door low"]],
  ]);
});

test("targets overlap when either is every variant or they share a group/row", () => {
  assert.equal(materialGroupTargetsOverlap([], [{ kind: "price_matrix", group_id: "h81" }]), true);
  assert.equal(materialGroupTargetsOverlap([{ kind: "price_matrix", group_id: "h81" }], [{ kind: "price_matrix", group_id: "h81", row_id: "open-d35" }]), true);
  assert.equal(materialGroupTargetsOverlap([{ kind: "price_matrix", group_id: "h81", row_id: "door" }], [{ kind: "price_matrix", group_id: "h81", row_id: "open-d35" }]), false);
  assert.equal(materialGroupTargetsOverlap([{ kind: "price_matrix", group_id: "h81" }], [{ kind: "accessory", group_id: "h81" }]), false);
});

test("one group linked twice needs labels, and the same label only for other variants", () => {
  const fronts = { id: "f", material_group_id: "wood", label_override: "Fronts", visible_for_targets: [], is_active: true };
  const structureDoors = { id: "s", material_group_id: "wood", label_override: "Structure", visible_for_targets: [{ kind: "price_matrix", group_id: "h81", row_id: "door" }], is_active: true };
  assert.equal(materialGroupLinkClash([], { material_group_id: "wood", label: null }), null);
  assert.match(materialGroupLinkClash([fronts], { material_group_id: "wood", label: "" }) ?? "", /own label/);
  assert.match(materialGroupLinkClash([fronts], { material_group_id: "wood", label: " fronts " }) ?? "", /same label/);
  assert.equal(materialGroupLinkClash([fronts, structureDoors], { material_group_id: "wood", label: "Structure", visible_for_targets: [{ kind: "price_matrix", group_id: "h81", row_id: "open-d35" }] }), null);
  assert.match(materialGroupLinkClash([fronts, structureDoors], { material_group_id: "wood", label: "Structure" }) ?? "", /same label/);
  // Changing a link is checked against the others only, and switched-off links and other groups never clash.
  assert.equal(materialGroupLinkClash([fronts], { id: "f", material_group_id: "wood", label: "Fronts" }), null);
  assert.equal(materialGroupLinkClash([{ ...fronts, is_active: false }, { ...fronts, id: "x", material_group_id: "metal" }], { material_group_id: "wood", label: "" }), null);
});
