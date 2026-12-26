import assert from "node:assert/strict";
import test from "node:test";
import {
  finishRowsForVisibleLinks,
  isMaterialGroupVisibleFor,
  materialGroupVisibilityLabels,
  normalizeMaterialGroupVisibilityTargets,
  visibleMaterialGroupLinks,
} from "./material-group-visibility.ts";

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
