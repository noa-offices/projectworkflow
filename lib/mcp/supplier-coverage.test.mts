import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { mock } from "node:test";

// The database reads are replaced with fixtures; the coverage rules, token and RPC call are real.
type Row = Record<string, unknown>;
let tables: Record<string, Row[]> = {};
mock.module("server-only", { defaultExport: {} });
const repository = await import("../products/supplier-price-repository");
mock.module(new URL("../products/supplier-price-repository.ts", import.meta.url).href, {
  namedExports: {
    ...repository,
    supplierRows: async (_client: unknown, table: string, _columns: string, filters: Record<string, unknown> = {}) => (tables[table] ?? []).filter((row) => Object.entries(filters).every(([key, value]) => row[key] === value)),
    supplierSourceDefinitionsForBrand: async () => (tables.supplier_source_definitions ?? []).map((row) => ({ id: row.id, name: row.name, profileId: null, isActive: row.is_active, confirmedFamilyCount: (tables.supplier_source_definition_families ?? []).filter((family) => family.definition_id === row.id).length, latestSource: null })),
  },
});
const coverage = await import("./supplier-coverage");
const { toolsForRole } = await import("./tools");
const { undoClaudeChange } = await import("./apply-price-check");

function reset() {
  tables = {
    supplier_source_definitions: [{ id: "D1", brand_id: "B1", name: "Seating", is_active: true }, { id: "D2", brand_id: "B1", name: "Desks", is_active: true }],
    supplier_source_definition_families: [{ definition_id: "D1", template_id: "T1" }, { definition_id: "D2", template_id: "T3" }],
    product_templates: [{ id: "T1", template_name: "Rana chair", brand_id: "B1", is_active: true }, { id: "T2", template_name: "Rana stool", brand_id: "B1", is_active: true }, { id: "T3", template_name: "Oxi desk", brand_id: "B1", is_active: true }, { id: "T4", template_name: "Old chair", brand_id: "B1", is_active: false }],
  };
}
const client = () => { const calls: Array<{ name: string; args: unknown }> = []; return { calls, rpc: async (name: string, args: unknown) => { calls.push({ name, args }); return { data: { change_id: "C1", added: 1, covered_now: 2 }, error: null }; } }; };

test("coverage: sources, uncovered and the product's own source are read without saving", async () => {
  reset();
  const result = await coverage.getSupplierCoverage({} as never, { template_id: "T2" });
  assert.deepEqual(result.covered_by, []);
  assert.deepEqual(result.supplier_sources.map((item) => item.name), ["Desks", "Seating"]);
  assert.deepEqual(result.uncovered_products.map((item) => item.template_id), ["T2"], "inactive products are not offered");
});

test("coverage: preview refuses products covered here or by another source, and saves nothing", async () => {
  reset();
  const c = client();
  const preview = await coverage.previewSupplierCoverage(c as never, { definition_id: "D1", template_ids: ["T1", "T3", "T4"] });
  assert.equal(preview.preview_token, null);
  assert.equal(preview.problems.length, 3);
  assert.match(preview.problems.join(" "), /already covered by Seating/);
  assert.match(preview.problems.join(" "), /already covered by Desks/);
  assert.match(preview.problems.join(" "), /not an active product/);
  assert.equal(c.calls.length, 0);
});

test("coverage: apply adds only after the preview's token and confirmed true, in ONE call with the coverage it expects", async () => {
  reset();
  const c = client();
  const preview = await coverage.previewSupplierCoverage(c as never, { definition_id: "D1", template_ids: ["T2"] });
  assert.deepEqual(preview.products_to_add, [{ template_id: "T2", product: "Rana stool" }]);
  await assert.rejects(coverage.applySupplierCoverage(c as never, { definition_id: "D1", template_ids: ["T2"], preview_token: preview.preview_token!, confirmed: false }));
  // Someone changed the coverage after the preview: refused.
  tables.supplier_source_definition_families.push({ definition_id: "D1", template_id: "T9" });
  await assert.rejects(coverage.applySupplierCoverage(c as never, { definition_id: "D1", template_ids: ["T2"], preview_token: preview.preview_token!, confirmed: true }), /changed after the preview/);
  tables.supplier_source_definition_families.pop();
  const result = await coverage.applySupplierCoverage(c as never, { definition_id: "D1", template_ids: ["T2"], preview_token: preview.preview_token!, confirmed: true });
  assert.equal(result.change_id, "C1");
  assert.equal(c.calls.length, 1);
  assert.deepEqual(c.calls[0], { name: "mcp_add_supplier_coverage", args: { p_definition_id: "D1", p_template_ids: ["T2"], p_expect_template_ids: ["T1"] } });
});

test("coverage: approver roles only; apply writes; undo uses its own function", async () => {
  const names = (role: string) => toolsForRole(role as never).map((tool) => tool.name);
  assert.ok(names("admin_manager").includes("apply_supplier_coverage"));
  assert.ok(!names("viewer").includes("preview_supplier_coverage"));
  assert.equal(toolsForRole("admin_manager" as never).find((tool) => tool.name === "apply_supplier_coverage")?.writes, true);
  const calls: string[] = [];
  const fake = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "C1", action: "supplier_coverage_add", changes: {}, undone_at: null }, error: null }) }) }) }), rpc: async (name: string) => { calls.push(name); return { data: { removed: 1 }, error: null }; } };
  await undoClaudeChange(fake as never, { change_id: "C1", confirmed: true });
  assert.deepEqual(calls, ["mcp_undo_supplier_coverage"]);
});

test("coverage SQL: the coverage screen's writer, no conflicts, version check, log, undo only of Claude's rows, connector allowlist", () => {
  const sql = readFileSync("supabase/proposed/mcp_supplier_coverage.sql", "utf8");
  assert.match(sql, /supplier_price_review_write\('definition_coverage'/);
  assert.match(sql, /current_user_can_approve_brand_prices\(\)/);
  assert.match(sql, /covered by another Supplier source/);
  assert.match(sql, /changed after the preview/);
  assert.match(sql, /'supplier_coverage_add'/);
  assert.match(sql, /delete from public\.supplier_source_definition_families where definition_id = def\.id and template_id = any\(added\)/);
  assert.match(sql, /'rpc\/mcp_add_supplier_coverage', 'rpc\/mcp_undo_supplier_coverage'/);
  assert.match(sql, /'rpc\/mcp_apply_template_draft', 'rpc\/mcp_undo_template_draft'/, "keeps the live allowlist");
});
