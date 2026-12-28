import assert from "node:assert/strict";
import test from "node:test";
import { checkProductJson } from "../mcp/product-json.js";
import { parseSmartProductJsonImport } from "./smart-product-json-import.js";
import { reviewedProductTemplateDraftForApply } from "./smart-product-review.js";
import { smartSetupApplyBlockingIssues, smartSetupDraftApplyCheck, initialSmartSetupReviewSubgroups } from "./smart-setup-apply-gate.js";
import { mapSmartDraftForApply, mapSmartDraftForApplyChecked } from "./smart-setup-apply-preview.js";
import { smartSetupLostRowMessages, smartSetupRowAccounting, SmartSetupLostRowsError } from "./smart-setup-row-accounting.js";
import { accessoryGroupsWithoutApplicability } from "./smart-setup-applicability-warnings.js";
import { enosiLikeJson } from "./testing/enosi-like-draft.js";

const unit = (id: string, label: string, price: number) => ({ id, label, displayName: label, currency: "EUR", dimensions: null, specification: `${label}.`, supplierCodes: [`156 ${id}`], referenceCodes: [], prices: { std: price } });

/** Enosi-like draft plus a one-column matrix whose label says "Modular" (the case that lost 5 rows). */
function withModularUnits() {
  const json = JSON.parse(enosiLikeJson());
  json.pricing.priceMatrices.push({ id: "enosi-modular", label: "Enosi Modular Units", columns: [{ id: "std", label: "Standard" }], rows: [unit("mu-1", "Modular Unit 1", 400), unit("mu-2", "Modular Unit 2", 420), unit("mu-3", "Modular Unit 3", 450), unit("mu-4", "Modular Unit 4", 480), unit("mu-5", "Modular Unit 5", 500)] });
  return JSON.stringify(json);
}

function parsed(json: string) {
  const result = parseSmartProductJsonImport(json);
  assert.ok("validation" in result && result.kind === "valid", "the test JSON must parse");
  return result.validation.draft!;
}

test("1: a matrix labelled Modular is applied to Category / Matrix like any other matrix", () => {
  const { draft, plan, issues } = smartSetupDraftApplyCheck(parsed(withModularUnits()));
  assert.equal(plan.routes.find((route) => route.key === "matrix:enosi-modular")?.destination, "category_matrix");
  const mapped = mapSmartDraftForApplyChecked(reviewedProductTemplateDraftForApply(draft), plan);
  const group = mapped.categoryResult.groups.find((entry) => entry.id === "enosi-modular");
  assert.ok(group, "the Modular Units matrix must reach Category / Matrix");
  assert.equal(group.items.length, 5);
  assert.deepEqual(issues.map((issue) => issue.text), []);
});

test("1: Apply refuses and names the group when a row that is not set to Skip would be dropped", () => {
  const { draft, plan } = smartSetupDraftApplyCheck(parsed(withModularUnits()));
  const mapped = mapSmartDraftForApply(reviewedProductTemplateDraftForApply(draft), plan);
  // Simulate a mapping that drops two rows silently.
  const group = mapped.categoryResult.groups.find((entry) => entry.id === "enosi-modular")!;
  group.items = group.items.slice(0, 3);
  const accounting = smartSetupRowAccounting(draft, plan, mapped);
  assert.equal(accounting.lost.length, 1);
  assert.deepEqual(accounting.lost[0].missingRowIds, ["mu-4", "mu-5"]);
  const [message] = smartSetupLostRowMessages(accounting);
  assert.match(message, /"Enosi Modular Units" would lose 2 of 5 rows/);
  assert.ok(new SmartSetupLostRowsError([message]).message.includes("Enosi Modular Units"));
});

test("1: a group set to Skip is counted as skipped, not lost", () => {
  const { draft, plan } = smartSetupDraftApplyCheck(parsed(withModularUnits()));
  const skipPlan = { ...plan, routes: plan.routes.map((route) => route.key === "option:cable" ? { ...route, destination: "skip" as const } : route) };
  const mapped = mapSmartDraftForApply(reviewedProductTemplateDraftForApply(draft), skipPlan);
  const accounting = smartSetupRowAccounting(draft, skipPlan, mapped);
  assert.equal(accounting.lost.length, 0);
  assert.equal(accounting.rowsSkipped, 1);
  assert.equal(accounting.rowsToTemplate, accounting.rowsIn - 1);
  assert.deepEqual(smartSetupApplyBlockingIssues(draft, skipPlan, initialSmartSetupReviewSubgroups(draft)).map((issue) => issue.text), []);
});

test("2: check_product_json reports rows in and rows that reach the template, per group", async () => {
  const report = await checkProductJson(null as never, { json: withModularUnits() });
  assert.equal(report.status, "ok");
  assert.equal(report.summary?.rows_in, 12); // 4 desks + 5 modular units + 3 option items
  assert.equal(report.summary?.rows_to_template, report.summary?.rows_in);
  assert.ok(report.row_counts?.some((line) => line.startsWith("Enosi Modular Units [enosi-modular] matrix -> category_matrix: 5 in, 5 to template")), report.row_counts?.join("\n"));
});

test("3: an accessory group with no applicability is warned about when there are several main groups", async () => {
  const { draft, plan } = smartSetupDraftApplyCheck(parsed(withModularUnits()));
  const mapped = mapSmartDraftForApply(reviewedProductTemplateDraftForApply(draft), plan);
  assert.deepEqual(accessoryGroupsWithoutApplicability(mapped).map((entry) => entry.groupId), ["cable"]);
  const report = await checkProductJson(null as never, { json: withModularUnits() });
  assert.ok(report.warnings.some((warning) => warning.where === "optionGroups / cable" && /shows on every model of all 3 main groups/.test(warning.message)), JSON.stringify(report.warnings));
});

test("3: no applicability warning for a product with one main group", () => {
  const json = JSON.parse(enosiLikeJson());
  json.pricing.priceMatrices = json.pricing.priceMatrices.slice(0, 1);
  json.optionGroups = json.optionGroups.filter((group: { id: string }) => group.id === "cable");
  const { draft, plan } = smartSetupDraftApplyCheck(parsed(JSON.stringify(json)));
  assert.deepEqual(accessoryGroupsWithoutApplicability(mapSmartDraftForApply(reviewedProductTemplateDraftForApply(draft), plan)), []);
});
