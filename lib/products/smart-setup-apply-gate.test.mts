import assert from "node:assert/strict";
import test from "node:test";
import { checkProductJson } from "../mcp/product-json.js";
import { parseSmartProductJsonImport } from "./smart-product-json-import.js";
import { smartSetupDraftApplyCheck } from "./smart-setup-apply-gate.js";

// Shape of the "Enosi" desk draft: price matrices with two leg-finish columns, desk rows named
// "for Service Unit", and accessory rules that point at those matrix rows.
const deskRow = (id: string, label: string, painted: number, chromed: number) => ({
  id, label, displayName: label, currency: "EUR", dimensions: null, specification: `${label}.`,
  supplierCodes: [`156 ${id.slice(-3)}`], referenceCodes: [], prices: { "painted-legs": painted, "chromed-legs": chromed },
});
const columns = [{ id: "painted-legs", label: "Painted Legs" }, { id: "chromed-legs", label: "Chromed Legs" }];
const item = (id: string, label: string, price: number) => ({ id, label, displayName: label, price, currency: "EUR", dimensions: null, specification: `${label}.`, supplierCodes: [`156 ${id}`], referenceCodes: [] });
const rule = (groupId: string, rowId: string, extra: Record<string, unknown> = {}) => ({ target: { kind: "price_matrix", group_id: groupId, row_id: rowId }, visible: true, required: false, ...extra });

function enosiLikeJson(overrides: { serviceUnitTargetRow?: string } = {}) {
  return JSON.stringify({
    version: 1,
    defaultCurrency: "EUR",
    template: { templateName: "Desk family", templateCode: null, itemCode: "156", internalSelectionName: null, description: null, specification: "Executive desk.", origin: null, supplierName: null, dimensions: null, supplierCodes: [], referenceCodes: [] },
    subCategories: ["Executive Desk"],
    pricing: {
      workstationRows: [], baseModelRows: [], modularGroups: [],
      priceMatrices: [
        { id: "foil", label: "Desk - Foil Top", columns, rows: [deskRow("desk-303", "Executive Desk - Foil Top - W1800 mm", 1187, 1419), deskRow("desk-313", "Executive Desk for Service Unit - 1 Short Leg - Foil Top - W1800 mm", 1148, 1340)] },
        { id: "glass", label: "Desk - Glass Top", columns, rows: [deskRow("desk-401", "Executive Desk - Glass Top - W1800 mm", 1500, 1700), deskRow("desk-405", "Executive Desk for Service Unit - 1 Short Leg - Glass Top - W1800 mm", 1450, 1650)] },
      ],
    },
    optionGroups: [
      {
        id: "service-units", label: "Service Unit - Required for Short-Leg Desks",
        selection: { mode: "required_choose_at_least_one", minSelections: 1, maxSelections: null, defaultItemIds: [] },
        conditionalConfiguration: { role: "companion", selection: "exactly_one", applicability: [
          rule("foil", overrides.serviceUnitTargetRow ?? "desk-313", { required: true, fixed_quantity: 1, allowed_item_ids: ["223"] }),
          rule("glass", "desk-405", { required: true, fixed_quantity: 1, allowed_item_ids: ["223"] }),
        ] },
        items: [item("223", "Service Unit on Adjustable Feet - W1225 mm", 1063)],
      },
      {
        id: "modesty", label: "Modesty Panel",
        selection: { mode: "optional", minSelections: 0, maxSelections: 1, defaultItemIds: [] },
        conditionalConfiguration: { role: "conditional_option", selection: "exactly_one", applicability: [rule("foil", "desk-303"), rule("glass", "desk-401")] },
        items: [item("501", "Modesty Panel - W1800 mm", 210)],
      },
      { id: "cable", label: "Cable Management", selection: { mode: "optional", minSelections: 0, maxSelections: null, defaultItemIds: [] }, items: [item("601", "Cable Tray", 95)] },
    ],
    materialSuggestions: [], linkedFamilySuggestions: [], extractionWarnings: [], confidence: 0.9, sources: [],
  });
}

function parsed(json: string) {
  const result = parseSmartProductJsonImport(json);
  assert.ok("validation" in result && result.kind === "valid", "the test JSON must parse");
  return result.validation.draft!;
}

test("price matrices with several columns open as Category / Matrix even when rows mention a service unit", () => {
  const { plan, issues } = smartSetupDraftApplyCheck(parsed(enosiLikeJson()));
  const destinations = Object.fromEntries(plan.routes.map((route) => [route.key, route.destination]));
  assert.equal(destinations["matrix:foil"], "category_matrix");
  assert.equal(destinations["matrix:glass"], "category_matrix");
  assert.equal(destinations["option:service-units"], "accessory");
  assert.equal(destinations["option:modesty"], "accessory");
  assert.deepEqual(issues.map((issue) => issue.text), [], "nothing should block Apply");
});

test("a one-column matrix that accessory rules point at as Category / Matrix rows stays Category / Matrix", () => {
  const json = JSON.parse(enosiLikeJson());
  for (const matrix of json.pricing.priceMatrices) {
    matrix.columns = [{ id: "painted-legs", label: "Painted Legs" }];
    for (const row of matrix.rows) row.prices = { "painted-legs": row.prices["painted-legs"] };
  }
  const { plan, issues } = smartSetupDraftApplyCheck(parsed(JSON.stringify(json)));
  assert.equal(plan.routes.find((route) => route.key === "matrix:foil")?.destination, "category_matrix");
  assert.deepEqual(issues.map((issue) => issue.text), []);
});

test("the draft check reports what would block Apply before the draft is saved", async () => {
  // Rule points at a desk row that does not exist: Apply would block it, so the check must too.
  const report = await checkProductJson(null as never, { json: enosiLikeJson({ serviceUnitTargetRow: "desk-999" }) });
  assert.equal(report.status, "blocked");
  assert.match(report.blocking.map((issue) => issue.message).join("\n"), /not routed to Base \/ Model, Category \/ Matrix, or Modular Pricing/);
});

test("the draft check passes the Enosi-like draft that Apply accepts", async () => {
  const report = await checkProductJson(null as never, { json: enosiLikeJson() });
  assert.deepEqual(report.blocking, []);
  assert.equal(report.status, "ok");
});
