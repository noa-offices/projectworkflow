import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { deriveVisualSubgroupFamilyLabel, inferBaseModelVisualSubgroups } from "./smart-product-base-model-auto-subgroups.js";
import { inferNativeMainProductFamilies } from "./smart-product-base-model-auto-subgroups.js";

function row(id: string, displayName: string | null, extra: Partial<{ label: string | null; dimensionsRawText: string; price: number }> = {}) {
  return { id, displayName, label: extra.label ?? null, dimensionsRawText: extra.dimensionsRawText, price: extra.price };
}

test("deriveVisualSubgroupFamilyLabel strips only a trailing variable size/dimension token", () => {
  assert.equal(deriveVisualSubgroupFamilyLabel("SIGMA_Q Desk for COMBY - 120"), "SIGMA_Q Desk for COMBY");
  assert.equal(deriveVisualSubgroupFamilyLabel("SIGMA_Q Desk for COMBY - 140"), "SIGMA_Q Desk for COMBY");
  assert.equal(deriveVisualSubgroupFamilyLabel("Desk 120x80"), "Desk");
  assert.equal(deriveVisualSubgroupFamilyLabel("Desk W120"), "Desk");
  assert.equal(deriveVisualSubgroupFamilyLabel("Desk Top Access - 120"), "Desk Top Access");
});

test("8: ungrouped rows with a stable repeated family naming pattern are auto-organized into a visual subgroup", () => {
  const rows = [row("d1", "SIGMA_Q Desk for COMBY - 120"), row("d2", "SIGMA_Q Desk for COMBY - 140"), row("d3", "SIGMA_Q Desk for COMBY - 160")];
  const subgroups = inferBaseModelVisualSubgroups(rows);
  assert.equal(subgroups.length, 1);
  assert.equal(subgroups[0].subgroup_name, "SIGMA_Q Desk for COMBY");
  assert.deepEqual(subgroups[0].row_ids, ["d1", "d2", "d3"]);
});

test("9: the Sigma-style family set produces separate, non-merged subgroups for each distinct commercial family", () => {
  const rows = [
    row("qd1", "SIGMA_Q Desk for COMBY - 120"), row("qd2", "SIGMA_Q Desk for COMBY - 140"),
    row("qb1", "SIGMA_Q Bench for COMBY - 120"), row("qb2", "SIGMA_Q Bench for COMBY - 140"),
    row("ld1", "SIGMA_L Desk for COMBY - 120"), row("ld2", "SIGMA_L Desk for COMBY - 160"),
    row("lb1", "SIGMA_L Bench for COMBY - 120"), row("lb2", "SIGMA_L Bench for COMBY - 160"),
    row("qp1", "SIGMA_Q Desk for P58 - 120"), row("qp2", "SIGMA_Q Desk for P58 - 140"),
    row("lp1", "SIGMA_L Desk for P58 - 120"), row("lp2", "SIGMA_L Desk for P58 - 140"),
  ];
  const subgroups = inferBaseModelVisualSubgroups(rows);
  assert.deepEqual(subgroups.map((subgroup) => subgroup.subgroup_name).toSorted(), [
    "SIGMA_L Bench for COMBY", "SIGMA_L Desk for COMBY", "SIGMA_L Desk for P58",
    "SIGMA_Q Bench for COMBY", "SIGMA_Q Desk for COMBY", "SIGMA_Q Desk for P58",
  ].toSorted());
  assert.equal(subgroups.length, 6, "Each distinct commercial family must form its own subgroup, never merged with another");
  const assignedIds = new Set(subgroups.flatMap((subgroup) => subgroup.row_ids));
  assert.equal(assignedIds.size, rows.length, "Every row must be assigned to exactly one subgroup");
});

test("10: a single-occurrence (weak/ambiguous) family label is left Ungrouped rather than forced into its own subgroup", () => {
  const rows = [row("a", "SIGMA_Q Desk for COMBY - 120"), row("b", "SIGMA_Q Desk for COMBY - 140"), row("c", "One-Off Special Item - 90")];
  const subgroups = inferBaseModelVisualSubgroups(rows);
  assert.equal(subgroups.length, 1);
  assert.ok(!subgroups.some((subgroup) => subgroup.row_ids.includes("c")), "The lone unmatched row must remain out of every subgroup (falls through to Ungrouped)");
});

test("11: rows are never grouped by dimensions alone", () => {
  const rows = [row("a", "SIGMA_Q Desk for COMBY - 120", { dimensionsRawText: "1200x600" }), row("b", "SIGMA_L Bench for P58 - 120", { dimensionsRawText: "1200x600" })];
  const subgroups = inferBaseModelVisualSubgroups(rows);
  assert.equal(subgroups.length, 0, "Identical dimensions on differently-named rows must never form a subgroup");
});

test("12: rows are never grouped by price alone", () => {
  const rows = [row("a", "SIGMA_Q Desk for COMBY - 120", { price: 499 }), row("b", "SIGMA_L Bench for P58 - 120", { price: 499 })];
  const subgroups = inferBaseModelVisualSubgroups(rows);
  assert.equal(subgroups.length, 0, "Identical prices on differently-named rows must never form a subgroup");
});

test("rows with no name and rows reducing to a bare number never form or join a subgroup", () => {
  const rows = [row("a", null), row("b", ""), row("c", "120"), row("d", "140"), row("e", "SIGMA_Q Desk for COMBY - 120"), row("f", "SIGMA_Q Desk for COMBY - 140")];
  const subgroups = inferBaseModelVisualSubgroups(rows);
  assert.equal(subgroups.length, 1);
  assert.deepEqual(subgroups[0].row_ids, ["e", "f"]);
});

test("inference never mutates the input rows and produces pricing-authoritative-safe review metadata only", () => {
  const rows = [row("a", "SIGMA_Q Desk for COMBY - 120"), row("b", "SIGMA_Q Desk for COMBY - 140")];
  const before = structuredClone(rows);
  const subgroups = inferBaseModelVisualSubgroups(rows);
  assert.deepEqual(rows, before);
  subgroups.forEach((subgroup) => {
    assert.equal(typeof subgroup.id, "string");
    assert.equal(subgroup.is_active, true);
    assert.equal(typeof subgroup.sort_order, "number");
  });
});

const mixedRows = [
  row("tray", "Pedestal with Top Tray - 90"),
  row("desk-120", "Desk - 120"),
  row("desk-140", "Desk - 140"),
  row("cabinet", "Cabinet - 80"),
];
const deskFamily = {
  id: "auto-desk",
  subgroup_name: "Desk",
  sort_order: 0,
  is_active: true,
  row_ids: ["desk-120", "desk-140"],
};

test("default Base/Model inference includes only repeated families in a mixed list", () => {
  assert.deepEqual(inferBaseModelVisualSubgroups(mixedRows), [deskFamily]);
});

test("opted-in Base/Model inference includes single-row families in first-seen order", () => {
  const groups = inferBaseModelVisualSubgroups(mixedRows, undefined, { includeSingleRowFamilies: true });
  assert.deepEqual(groups, [
    { id: "auto-pedestal-with-top-tray", subgroup_name: "Pedestal with Top Tray", sort_order: 0, is_active: true, row_ids: ["tray"] },
    { ...deskFamily, sort_order: 1 },
    { id: "auto-cabinet", subgroup_name: "Cabinet", sort_order: 2, is_active: true, row_ids: ["cabinet"] },
  ]);
});

test("opted-in Base/Model inference leaves an all-singleton list flat", () => {
  const rows = [row("desk", "Desk - 120"), row("cabinet", "Cabinet - 80")];
  assert.deepEqual(inferBaseModelVisualSubgroups(rows, undefined, { includeSingleRowFamilies: true }), []);
});

test("opted-in Base/Model inference still skips system bases and numeric-only names", () => {
  const rows = [
    ...mixedRows,
    { ...row("system-desk", "Desk - 160"), role: "system_base" },
    { ...row("system-base", "System Base"), role: "system_base" },
    row("numeric", "120"),
  ];
  const assignedIds = inferBaseModelVisualSubgroups(rows, undefined, { includeSingleRowFamilies: true })
    .flatMap((group) => group.row_ids);
  assert.deepEqual(assignedIds, mixedRows.map(({ id }) => id));
});

test("native Main Product inference still includes only repeated families in a mixed list", () => {
  assert.deepEqual(inferNativeMainProductFamilies(mixedRows), [deskFamily]);
});

test("opted-in Mobile Pedestal inference assigns all 18 models across eight families", () => {
  const families = [
    { name: "3 Drawer Mobile Pedestal (Metal)", count: 7 },
    { name: "2 Drawer Mobile Pedestal (Metal)", count: 2 },
    { name: "2 Drawer Hanging Cabinet", count: 3 },
    { name: "1 Drawer Hanging Cabinet", count: 2 },
    { name: "2 Drawer Mobile Pedestal with Top Tray", count: 1 },
    { name: "3 Drawer Mobile Pedestal with Handle (Melamine)", count: 1 },
    { name: "3 Drawer Mobile Pedestal with Knife Edge Handle (Melamine)", count: 1 },
    { name: "1 Drawer + 1 Door Hanging Cabinet", count: 1 },
  ];
  const rows = families.flatMap(({ name, count }, familyIndex) => Array.from({ length: count }, (_, rowIndex) =>
    row(`model-${familyIndex}-${rowIndex}`, `${name} - ${120 + rowIndex * 10}`),
  ));
  const groups = inferBaseModelVisualSubgroups(rows, undefined, { includeSingleRowFamilies: true });
  assert.equal(rows.length, 18);
  assert.deepEqual(groups.map((group) => ({ name: group.subgroup_name, count: group.row_ids.length })), families);
  assert.deepEqual(groups.flatMap((group) => group.row_ids).toSorted(), rows.map(({ id }) => id).toSorted());
});

test("only fresh Base/Model JSON validation opts into single-row families", () => {
  // The initial subgroups moved to the shared Apply gate (also used by Claude's draft check); the screen calls it with its mode.
  assert.match(readFileSync("components/products/smart-product-json-import.tsx", "utf8"), /setReviewedSubgroups\(initialSmartSetupReviewSubgroups\(nextDraft, mode\)\)/);
  const source = readFileSync("lib/products/smart-setup-apply-gate.ts", "utf8");
  assert.match(source, /mode === "edit_existing"\s*\? inferBaseModelVisualSubgroups\(baseModelRows\)\s*:\s*inferBaseModelVisualSubgroups\(baseModelRows, undefined, \{ includeSingleRowFamilies: true \}\)/);
  assert.equal(source.match(/includeSingleRowFamilies:\s*true/g)?.length, 1);
});
