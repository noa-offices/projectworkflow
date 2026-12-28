import assert from "node:assert/strict";
import test from "node:test";
import { checkProductJson } from "../mcp/product-json.js";
import { parseSmartProductJsonImport } from "./smart-product-json-import.js";
import { initialSmartSetupReviewSubgroups, smartSetupApplyBlockingIssues, smartSetupDraftApplyCheck } from "./smart-setup-apply-gate.js";
import { smartRouteWithDestination } from "./smart-product-review-routing.js";
import { smartSetupRootCauses } from "./smart-setup-root-causes.js";
import { enosiLikeJson } from "./testing/enosi-like-draft.js";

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

test("many issues from matrices set to Accessory show one root cause, and Fix all clears them", () => {
  const { draft, plan } = smartSetupDraftApplyCheck(parsed(enosiLikeJson()));
  // What Enosi opened with before: desk matrices routed to Accessory / Configuration.
  const wrong = { ...plan, routes: plan.routes.map((route) => route.sourceKind === "matrix" ? smartRouteWithDestination(draft, route, "accessory") : route) };
  const subgroups = initialSmartSetupReviewSubgroups(draft);
  const issues = smartSetupApplyBlockingIssues(draft, wrong, subgroups);
  assert.ok(issues.length >= 3, "the wrong routing must block Apply");
  const report = smartSetupRootCauses(draft, wrong, subgroups);
  assert.equal(report.causes.length, 1);
  assert.match(report.causes[0].text, /2 groups .* are set to Accessory \/ Configuration, but other groups' rules point at their rows\. Change them to Category \/ Matrix Pricing\./);
  assert.equal(report.causes[0].explainedIssueCount, issues.length);
  assert.deepEqual(report.causes[0].routeKeys.sort(), ["matrix:foil", "matrix:glass"]);
  assert.ok(report.fixAll);
  assert.deepEqual(smartSetupApplyBlockingIssues(draft, report.fixAll!, subgroups), []);
  assert.equal(report.fixAll!.routes.find((route) => route.key === "matrix:foil")?.destination, "category_matrix");
});

test("no root cause is offered when Apply is not blocked", () => {
  const { draft, plan } = smartSetupDraftApplyCheck(parsed(enosiLikeJson()));
  const report = smartSetupRootCauses(draft, plan, initialSmartSetupReviewSubgroups(draft));
  assert.deepEqual(report.causes, []);
  assert.equal(report.fixAll, null);
});
