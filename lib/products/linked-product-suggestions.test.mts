import assert from "node:assert/strict";
import test from "node:test";
import {
  linkedAddAnotherLabel,
  linkedPositionPlaceholder,
  linkedRowWidthCm,
  mainProductPlaces,
  mainProductUnitWidthCm,
  rowsByWidthMatch,
  suggestedLinkedQuantity,
  widthMatchedRow,
} from "./linked-product-suggestions";

const bench6 = { id: "r-b6-160", display_name: "R Bench 6 Persons W160 D145.2", variant_name: "R Bench 6 Persons W160 D145.2", dimension: "W:4800 D:1452 H:736 mm" };
const run3 = { id: "r-run3", display_name: "R Desk Run 3 Desks W140 D80", dimension: "W:4200 D:800 H:736 mm" };
const desk = { id: "p-desk", display_name: "P Desk W120 D70", dimension: "W:1200 D:700 H:736 mm" };
const workstation = { id: "ws", display_name: "R Workstation Right W140 D140", dimension: "W:1400 D:1400 H:736 mm" };
const plainDesk = { id: "plain", display_name: "Executive desk", dimension: "W:1800 D:900 H:750 mm" };
const front = [100, 120, 140, 160, 180].map((length, index) => ({
  id: `front-${length}`,
  display_name: `Melamine Front Screen, L:${length} D:2.5 H:38.2`,
  variant_name: `Melamine Front Screen L${length}`,
  dimension: `W:${length * 10} D:25 H:382 mm`,
  sort_order: index,
}));
const lateral = [60, 70, 80].map((length) => ({ id: `lat-${length}`, variant_name: `Melamine Lateral Screen L${length}`, dimension: `W:${length * 10} D:25 H:382 mm` }));
const pedestals = [{ id: "p301", display_name: "Mobile Pedestal 3 Drawers - Wooden Drawers", dimension: "W:421 D:552 H:573 mm" }];

test("main product width is the per-place W from the row name, not the overall size", () => {
  assert.equal(mainProductUnitWidthCm(bench6), 160);
  assert.equal(mainProductUnitWidthCm(run3), 140);
  assert.equal(mainProductUnitWidthCm(desk), 120);
  assert.equal(mainProductUnitWidthCm(plainDesk), 180);
  assert.equal(mainProductUnitWidthCm(null), null);
});

test("linked row length comes from the name only", () => {
  assert.equal(linkedRowWidthCm(front[3]), 160);
  assert.equal(linkedRowWidthCm({ variant_name: "Felt Angular Screen", dimension: "W:588 D:588 H:382 mm" }), null);
  assert.equal(linkedRowWidthCm(pedestals[0]), null);
});

test("width match picks the same width, else the nearest smaller, else nothing", () => {
  assert.equal(widthMatchedRow(front, 160)?.id, "front-160");
  assert.equal(widthMatchedRow(front, 150)?.id, "front-140");
  assert.equal(widthMatchedRow(front, 90), null);
  assert.equal(widthMatchedRow(lateral, 160)?.id, "lat-80");
  assert.equal(widthMatchedRow(pedestals, 160), null);
  assert.equal(widthMatchedRow(front, null), null);
});

test("matching sizes are listed first, the others keep their order", () => {
  const { matching, others } = rowsByWidthMatch(front, 160);
  assert.deepEqual(matching.map((row) => row.id), ["front-160"]);
  assert.deepEqual(others.map((row) => row.id), ["front-100", "front-120", "front-140", "front-180"]);
  assert.equal(rowsByWidthMatch(front, null).others.length, 5);
});

test("persons and desks are read from the main row name", () => {
  assert.deepEqual(mainProductPlaces(bench6), { persons: 6, desks: null, bench: true, run: false });
  assert.deepEqual(mainProductPlaces(run3), { persons: null, desks: 3, bench: false, run: true });
});

test("suggested quantity per link", () => {
  const screen = (row: { variant_name?: string; display_name?: string }, mainRow: object | null, familyName = "") =>
    suggestedLinkedQuantity({ linkLabel: "Screen", childName: "universal Screen", linkedRow: row, linkedFamilyName: familyName, mainRow });
  const pedestal = (mainRow: object | null) => suggestedLinkedQuantity({ linkLabel: "Pedestal", childName: "Universal Pedestals", mainRow });

  assert.equal(pedestal(bench6), 6);
  assert.equal(pedestal(run3), 3);
  assert.equal(pedestal(desk), 1);
  assert.equal(pedestal(null), 1);
  assert.equal(screen(front[3], bench6), 3);
  assert.equal(screen(front[3], { display_name: "R Bench 2 Persons W160 D145.2" }), 1);
  assert.equal(screen(front[3], run3), 3);
  assert.equal(screen(front[3], desk), 1);
  assert.equal(screen(front[3], workstation), 1);
  assert.equal(screen(lateral[2], bench6), 1);
  assert.equal(screen({ variant_name: "Felt Angular Screen" }, bench6), 1);
  assert.equal(screen({ variant_name: "Felt Front Screen-Modesty Panel L160" }, run3), 3);
  assert.equal(screen({ variant_name: "Upholstered Dividing Single Panel L100" }, bench6), 1);
  assert.equal(screen({ variant_name: "Fabric L160" }, bench6, "S2 - Fabric Front Screens 25 mm"), 3);
  assert.equal(suggestedLinkedQuantity({ linkLabel: "Cable tray", mainRow: bench6 }), 1);
});

test("wording follows the link label", () => {
  assert.equal(linkedAddAnotherLabel("Pedestal"), "Add another pedestal");
  assert.equal(linkedAddAnotherLabel("Screen"), "Add another screen");
  assert.equal(linkedPositionPlaceholder("Pedestal", "Universal Pedestals", 0), "");
  assert.equal(linkedPositionPlaceholder("Screen", "universal Screen", 0), "e.g. Front screen");
  assert.equal(linkedPositionPlaceholder("Screen", "universal Screen", 1), "e.g. Side screen");
});

test("lowest linked price covers base rows and matrix cells, ignoring 0 and inactive rows", async () => {
  const { lowestLinkedPrice } = await import("./linked-product-suggestions");
  assert.deepEqual(lowestLinkedPrice([{ price: 81, currency: "EUR" }, { price: 0 }, { price: 10, is_active: false }], [{ items: [{ prices: { "cat-b": 120, "cat-c": 60 }, currency: "EUR" }] }], "AED"), { amount: 60, currency: "EUR" });
  assert.deepEqual(lowestLinkedPrice([{ price: 221 }], [], "EUR"), { amount: 221, currency: "EUR" });
  assert.equal(lowestLinkedPrice([], [], "EUR"), null);
});

test("Add on the Universal Screen shape: width-matched row + suggested qty, a picked row is never replaced", async () => {
  const { linkedAddSelection } = await import("./linked-product-suggestions");
  const { baseModelPricingGroups, flattenBaseModelPricingRows } = await import("./base-model-pricing-groups");
  const { groupedStandardCategoryPricingRows } = await import("./category-pricing-groups");
  const lengths = [100, 120, 140, 160, 180];
  const rawBase = [
    { id: "mel-front", pricing_type: "base_model_group", group_name: "S1 - Melamine Front Screens", is_active: true, sort_order: 0,
      items: lengths.map((l, i) => ({ id: `mf-${l}`, variant_name: `Melamine Front Screen L${l}`, display_name: `Melamine Front Screen, L:${l} D:2.5 H:38.2`, price: 60 + i, is_active: true, sort_order: i })) },
    { id: "mel-lateral", pricing_type: "base_model_group", group_name: "S1 - Melamine Lateral Screens", is_active: true, sort_order: 2,
      items: [60, 70, 80].map((l, i) => ({ id: `ml-${l}`, variant_name: `Melamine Lateral Screen L${l}`, price: 40 + i, is_active: true, sort_order: i })) },
  ];
  const rawMatrix = [
    { id: "fab-front", pricing_type: "category_group", group_name: "S2 - Fabric Front Screens 25 mm", is_active: true, sort_order: 1, price_categories: ["cat-b"],
      items: lengths.map((l, i) => ({ id: `ff-${l}`, variant_name: `Fabric Front Screen L${l}`, is_active: true, sort_order: i, prices: { "cat-b": 120 + i } })) },
  ];
  type Row = { id: string; variant_name: string; price: number; is_active?: boolean };
  const data = {
    variantGroups: baseModelPricingGroups<Row>(rawBase),
    variantRows: flattenBaseModelPricingRows<Row>(rawBase, { activeGroupsOnly: true }),
    categoryGroups: groupedStandardCategoryPricingRows(rawMatrix as never) as never,
    nativeSystemActive: false,
    linkLabel: "Screen",
    childName: "universal Screen",
  };
  const bench = { display_name: "R Bench 6 Persons W160 D145.2" };

  // Untouched line: the default family is the first matrix group; Add moves it from L100 to L160 and suggests 6 / 2 = 3.
  assert.deepEqual(linkedAddSelection({ ...data, stored: {}, mainRow: bench }), { categoryId: "ff-160", variantRowId: undefined, qty: 3 });
  // A row the user picked stays; only the qty is suggested.
  assert.deepEqual(linkedAddSelection({ ...data, stored: { categoryGroupId: "fab-front", categoryId: "ff-120" }, mainRow: bench }), { categoryId: undefined, variantRowId: undefined, qty: 3 });
  assert.deepEqual(linkedAddSelection({ ...data, stored: { variantRowId: "ml-60" }, mainRow: bench }), { categoryId: undefined, variantRowId: undefined, qty: 1 });
  // No main width (unknown product): nothing is preselected and the qty is 1.
  assert.deepEqual(linkedAddSelection({ ...data, stored: {}, mainRow: null }), { categoryId: undefined, variantRowId: undefined, qty: 1 });
  // Pedestals have no length in their names: no row change, qty = persons.
  const pedestalBase = [{ id: "mobile", pricing_type: "base_model_group", group_name: "Mobile", is_active: true, sort_order: 0,
    items: [{ id: "p301", variant_name: "Mobile Pedestal 3 Drawers - Wooden Drawers", price: 221, is_active: true, sort_order: 0 }] }];
  assert.deepEqual(linkedAddSelection({
    variantGroups: baseModelPricingGroups<Row>(pedestalBase), variantRows: flattenBaseModelPricingRows<Row>(pedestalBase, { activeGroupsOnly: true }),
    categoryGroups: [], nativeSystemActive: false, stored: {}, mainRow: bench, linkLabel: "Pedestal", childName: "Universal Pedestals",
  }), { categoryId: undefined, variantRowId: undefined, qty: 6 });
});
