import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { mock } from "node:test";
import type { PriceLine, LineMapping } from "../products/supplier-price-lines";

// The live comparison and the Brand targets are replaced with fixtures; everything else (rules, verdict, token, binding rows) is real.
let fixture: { sources: unknown[] } = { sources: [] };
let targets: unknown[] = [];
mock.module("server-only", { defaultExport: {} });
mock.module(new URL("../products/supplier-template-price-lines.ts", import.meta.url).href, { namedExports: { loadTemplatePriceLines: async () => structuredClone(fixture) } });
const repository = await import("../products/supplier-price-repository");
mock.module(new URL("../products/supplier-price-repository.ts", import.meta.url).href, {
  namedExports: { ...repository, supplierRows: async (_client: unknown, table: string) => (table === "product_templates" ? [{ id: "T1", template_name: "Rana chair", brand_id: "B1", pricing_version: "7" }] : []), supplierBrandTargets: async () => ({ targets, templates: [] }) },
});
const lines = await import("./supplier-price-lines");
const { toolsForRole } = await import("./tools");
const { undoClaudeChange } = await import("./apply-price-check");

const mapping = (targetKey: string, price: number, tier = "A"): LineMapping => ({ code: "RANA1", priceField: "price", sourceDimension: tier, tierLabel: tier, targetKey, pricingVersion: "7", targetPrice: price, targetCurrency: "EUR", preview: "same" });
const target = (key: string, price: number) => ({ key, template_id: "T1", brand_id: "B1", pricing_version: "7", price, currency: "EUR", price_field: "price" });
const line = (key: string, state: PriceLine["state"], extra: Partial<PriceLine> = {}): PriceLine => ({ key, code: "RANA1", field: key, ourPrice: 100, ourCurrency: "EUR", supplierPrice: 100, supplierCurrency: "EUR", difference: 0, state, ...extra });
const linkLine = (key: string, rows: Array<{ targetKey: string; price: number; taken?: boolean }>, suggestion?: string): PriceLine => line(key, "needs_mapping", {
  ourPrice: null, supplierPrice: 120,
  link: { sourceDimension: key, tierLabel: key, notInProduct: false, rows: rows.map((row) => ({ targetKey: row.targetKey, code: "RANA1", name: `Row ${row.targetKey}`, note: "", price: row.price, currency: "EUR", taken: Boolean(row.taken), mapping: mapping(row.targetKey, row.price, key) })), ...(suggestion ? { suggestion: { targetKey: suggestion, reason: "name" as const } } : {}) },
});
const source = (sourceLines: PriceLine[]) => ({ definitionId: "D1", sourceId: "S1", definitionName: "LAS MOBILI seating", title: "Feb 2026", effectiveFrom: "2026-01-02", lines: sourceLines, truncated: false, families: [], chosen: [], missing: [], check: null });

type Call = { name: string; args: unknown };
function client(answer: (name: string, args: unknown) => { data: unknown; error: unknown } = () => ({ data: { change_id: "C1", saved: 2 }, error: null })) {
  const calls: Call[] = [];
  const log: Record<string, unknown> = {};
  return {
    calls, log,
    rpc: async (name: string, args: unknown) => { calls.push({ name, args }); return answer(name, args); },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: log.row ?? null, error: null }) }) }) }),
  };
}

test("1: one product's price lines: the window's counts, its blockers, and only the lines that need attention, compact and paged", async () => {
  fixture = { sources: [source([line("ok1", "same"), line("ok2", "shared"), line("ch", "changed", { supplierPrice: 130, difference: 30 }), linkLine("B", [{ targetKey: "r1", price: 120 }, { targetKey: "r2", price: 150 }], "r1"), line("gone", "not_in_supplier_list", { supplierPrice: null, supplierCurrency: null })])] };
  const result = await lines.getTemplatePriceLines({} as never, { template_id: "T1" });
  const list = result.price_lists[0];
  assert.deepEqual(list.counts, { same: 2, changed: 1, needs_mapping: 1, other: 1, total_lines: 5 });
  assert.equal(list.can_mark_checked, false);
  assert.ok(list.blockers.some((text) => /1 line changed/.test(text)) && list.blockers.some((text) => /needs mapping/.test(text)), "the same blockers as the window");
  assert.deepEqual(list.attention_lines.map((item) => item.line_key), ["ch", "B", "gone"], "matching lines are left out");
  const linked = list.attention_lines.find((item) => item.line_key === "B")!;
  assert.equal(linked.supplier_price, "EUR 120.00");
  assert.equal(linked.suggested_row?.row_key, "r1");
  assert.equal(list.suggested_links, 1);
  fixture = { sources: [source(Array.from({ length: 95 }, (_, index) => line(`c${index}`, "changed")))] };
  const first = (await lines.getTemplatePriceLines({} as never, { template_id: "T1" })).price_lists[0];
  assert.equal(first.attention_lines.length, lines.ATTENTION_PAGE);
  assert.equal(first.next_offset, lines.ATTENTION_PAGE);
  assert.equal((await lines.getTemplatePriceLines({} as never, { template_id: "T1", offset: 80 })).price_lists[0].next_offset, null);
});

test("2: the mapping preview shows the supplier price and our price for every link, and saves nothing", async () => {
  fixture = { sources: [source([linkLine("A", [{ targetKey: "r1", price: 120 }], "r1"), linkLine("B", [{ targetKey: "r2", price: 150 }, { targetKey: "r3", price: 160 }], "r2"), line("ok", "same")])] };
  const c = client();
  const preview = await lines.previewPriceLineMappings(c as never, { template_id: "T1", all_suggested: true });
  assert.equal(c.calls.length, 0, "no write");
  assert.equal(preview.links_total, 2);
  assert.deepEqual(preview.links.map((item) => [item.supplier_line, item.supplier_price, item.our_price]), [["RANA1 · A", "EUR 120.00", "EUR 120.00"], ["RANA1 · B", "EUR 120.00", "EUR 150.00"]]);
  assert.match(preview.warning, /whole brand and is used for future price lists/);
  assert.ok(preview.preview_token);
  const own = await lines.previewPriceLineMappings(c as never, { template_id: "T1", links: [{ line_key: "B", row_key: "r3" }] });
  assert.deepEqual(own.links.map((item) => item.our_price), ["EUR 160.00"]);
  const bad = await lines.previewPriceLineMappings(c as never, { template_id: "T1", links: [{ line_key: "B", row_key: "nope" }, { line_key: "ok", row_key: "x" }] });
  assert.equal(bad.preview_token, null);
  assert.equal(bad.problems.length, 2);
});

test("2: a row taken twice, or a taken row, is refused before anything is saved", () => {
  const twice = lines.planMappings(source([linkLine("A", [{ targetKey: "r1", price: 120 }], "r1"), linkLine("B", [{ targetKey: "r1", price: 120 }], "r1")]) as never, { all_suggested: true });
  assert.match(twice.problems.join(" "), /same row is also chosen/);
  const taken = lines.planMappings(source([linkLine("A", [{ targetKey: "r1", price: 120, taken: true }])]) as never, { links: [{ line_key: "A", row_key: "r1" }] });
  assert.match(taken.problems.join(" "), /already linked/);
});

test("2 and 4: apply saves every link in ONE call, only with confirmed true and the preview's token", async () => {
  fixture = { sources: [source([linkLine("A", [{ targetKey: "r1", price: 120 }], "r1"), linkLine("B", [{ targetKey: "r2", price: 150 }], "r2")])] };
  targets = [target("r1", 120), target("r2", 150)];
  const c = client();
  const { preview_token } = await lines.previewPriceLineMappings(c as never, { template_id: "T1", all_suggested: true });
  await assert.rejects(lines.applyPriceLineMappings(c as never, { template_id: "T1", all_suggested: true, preview_token: preview_token!, confirmed: false }), /confirmed true/);
  await assert.rejects(lines.applyPriceLineMappings(c as never, { template_id: "T1", all_suggested: true, preview_token: "0000", confirmed: true }), /changed after the preview/);
  assert.equal(c.calls.length, 0);
  const done = await lines.applyPriceLineMappings(c as never, { template_id: "T1", all_suggested: true, preview_token: preview_token!, confirmed: true });
  assert.equal(c.calls.length, 1, "one database call for the whole batch");
  assert.equal(c.calls[0].name, "mcp_save_price_line_mappings");
  const sent = (c.calls[0].args as { p_bindings: Array<{ kind: string; brand_id: string; target_keys: string[]; baseline_snapshot: unknown[] }> }).p_bindings;
  assert.deepEqual(sent.map((item) => [item.kind, item.brand_id, item.target_keys]), [["alias", "B1", ["r1"]], ["alias", "B1", ["r2"]]]);
  assert.ok(sent.every((item) => item.baseline_snapshot.length === 1), "the live baseline goes with every link");
  assert.equal(done.change_id, "C1");
  // A price that moved since the preview: the window's own check refuses, nothing is sent.
  targets = [target("r1", 125), target("r2", 150)];
  const d = client();
  await assert.rejects(lines.applyPriceLineMappings(d as never, { template_id: "T1", all_suggested: true, preview_token: preview_token!, confirmed: true }), /baseline changed/);
  assert.equal(d.calls.length, 0);
});

test("3 and 4: mark prices as checked uses the window's rules and refuses with the blocker list", async () => {
  fixture = { sources: [source([line("ok", "same"), line("ch", "changed")])] };
  const c = client();
  const preview = await lines.previewMarkPricesChecked(c as never, { template_id: "T1" });
  assert.equal(preview.can_mark_checked, false);
  assert.match(preview.blockers.join(" "), /1 line changed/);
  const refused = await lines.applyMarkPricesChecked(c as never, { template_id: "T1", confirmed: true });
  assert.equal(refused.marked, false);
  assert.ok(refused.blockers?.length);
  assert.equal(c.calls.length, 0, "nothing is written when a line fails");
  await assert.rejects(lines.applyMarkPricesChecked(c as never, { template_id: "T1", confirmed: false }), /confirmed true/);

  fixture = { sources: [source([line("ok1", "same"), line("ok2", "shared")])] };
  const d = client(() => ({ data: { change_id: "C2", check_id: "K1" }, error: null }));
  const done = await lines.applyMarkPricesChecked(d as never, { template_id: "T1", confirmed: true });
  assert.equal(done.marked, true);
  assert.deepEqual(d.calls.map((call) => call.name), ["mcp_mark_template_price_checked"]);
  assert.deepEqual(d.calls[0].args, { p_payload: { definition_id: "D1", source_id: "S1", template_id: "T1", expected_pricing_version: "7", line_count: 2, summary: { same: 1, shared: 1, families: [] } } });
});

test("4: undo_claude_change puts links back and takes the mark off through their own functions", async () => {
  for (const [action, fn] of [["price_line_mappings", "mcp_undo_price_line_mappings"], ["template_price_check", "mcp_undo_template_price_check"]] as const) {
    const c = client(() => ({ data: { change_id: "C" }, error: null }));
    c.log.row = { id: "C", action, template_id: "T1", version_after: null, changes: [], undone_at: null };
    await assert.rejects(undoClaudeChange(c as never, { change_id: "C", confirmed: false }), /confirmed true/);
    const done = await undoClaudeChange(c as never, { change_id: "C", confirmed: true });
    assert.equal(done.undone, true);
    assert.deepEqual(c.calls.map((call) => call.name), [fn]);
  }
});

test("4: the new tools use the window's roles; apply tools write; viewers get none", () => {
  const names = ["get_template_price_lines", "preview_price_line_mappings", "apply_price_line_mappings", "preview_mark_prices_checked", "apply_mark_prices_checked", "undo_claude_change", "list_claude_changes"];
  for (const role of ["system_owner", "admin_manager", "procurement_manager", "sales_coordinator", "designer"] as const) {
    const own = toolsForRole(role).map((tool) => tool.name);
    for (const name of names) assert.ok(own.includes(name), `${role} ${name}`);
  }
  for (const role of ["sales_designer", "viewer", "warehouse_staff"] as const) {
    const own = toolsForRole(role).map((tool) => tool.name);
    for (const name of names) assert.ok(!own.includes(name), `${role} ${name}`);
  }
  const writes = toolsForRole("system_owner").filter((tool) => tool.writes).map((tool) => tool.name);
  assert.ok(writes.includes("apply_price_line_mappings") && writes.includes("apply_mark_prices_checked"));
  assert.ok(!writes.includes("preview_price_line_mappings") && !writes.includes("get_template_price_lines"));
});

test("the SQL: same roles as the window, the window's writer, log and undo, nothing deleted, connector allowlist", () => {
  const sql = readFileSync("supabase/proposed/mcp_supplier_price_lines.sql", "utf8");
  for (const fn of ["mcp_save_price_line_mappings", "mcp_undo_price_line_mappings", "mcp_mark_template_price_checked", "mcp_undo_template_price_check"]) {
    const body = sql.slice(sql.indexOf(`create or replace function public.${fn}(`), sql.indexOf("revoke all on function", sql.indexOf(`create or replace function public.${fn}(`)));
    assert.match(body, /current_user_can_approve_brand_prices\(\)/, fn);
    assert.match(sql, new RegExp(`'rpc/${fn}'`), `${fn} in the allowlist`);
  }
  assert.doesNotMatch(sql, /\bdelete\s+from\b/i, "nothing is deleted");
  assert.match(sql, /supplier_price_review_write\('bindings'/);
  assert.match(sql, /supplier_price_review_write\('template_check_set'/);
  assert.match(sql, /where d\.brand_id = any\(p_brand_ids\) and c\.undone_at is null/, "an undone sign-off no longer counts");
  assert.doesNotMatch(sql, /product_templates\s+set|quotations\s+set|quotation_items\s+set/i, "no price or quotation is written");
  // Every name in today's live allowlist stays.
  for (const name of ["mcp_save_draft", "mcp_set_draft_status", "mcp_apply_brand_price_check_product", "mcp_undo_price_change", "mcp_finish_brand_price_check", "mcp_link_material_group", "mcp_undo_material_link", "mcp_apply_quotation_edit", "mcp_undo_quotation_edit"]) assert.match(sql, new RegExp(`'rpc/${name}'`), name);
});

test("the window and the connector read the same lines and save the same rows", () => {
  const action = readFileSync("components/quotations/supplier-price-lines-actions.ts", "utf8");
  assert.match(action, /return loadTemplatePriceLines\(await createClient\(\), templateId\)/);
  const save = readFileSync("app/products/price-updates/supplier-sources/actions.ts", "utf8");
  assert.match(save.match(/export async function confirmSupplierBindings[\s\S]*?\n\}/)?.[0] ?? "", /supplierBindingRows\(targets, brandId, proposals\)/);
  const page = readFileSync("app/products/templates/page.tsx", "utf8");
  assert.match(page, /supplierCodeBrandIds\.has\(selectedTemplate\.brand_id\) \? \(/, "5: the template page opens the window for supplier-code brands");
  assert.match(page, /<SupplierPriceLinesAction templateId=\{selectedTemplate\.id\}/);
});

const sharedLine = (key: string, rows: Array<{ key: string; price: number; templateId?: string; templateName?: string }>): PriceLine => line(key, "ambiguous", {
  ourPrice: null, supplierPrice: 200,
  shared: { code: "RANA1", priceField: "price", sourceDimension: "B", tierLabel: "B", preview: "shared", targets: rows.map((row) => ({ key: row.key, templateId: row.templateId ?? "T1", templateName: row.templateName ?? "Rana chair", label: `Row ${row.key}`, pricingVersion: "7", price: row.price, currency: "EUR" })) },
});

test("5: a line the window offers 'Map these N rows as shared' for is shown, previewed with every row and saved as ONE shared link", async () => {
  const rows = [{ key: "s1", price: 200 }, { key: "s2", price: 200 }, { key: "s3", price: 200, templateId: "T2", templateName: "Rana stool" }];
  // Two lines of one group carry the same shared link; it is saved once.
  fixture = { sources: [source([sharedLine("G1", rows), sharedLine("G2", rows), linkLine("A", [{ targetKey: "r1", price: 120 }], "r1")])] };
  targets = [target("r1", 120), ...rows.map((row) => ({ ...target(row.key, row.price), template_id: row.templateId ?? "T1" }))];
  const list = (await lines.getTemplatePriceLines({} as never, { template_id: "T1" })).price_lists[0];
  const offered = list.attention_lines.find((item) => item.line_key === "G1")!;
  assert.equal(offered.can_map_as_shared?.rows, 3);
  assert.deepEqual(offered.can_map_as_shared?.products, ["Rana chair", "Rana stool"]);
  const c = client();
  const preview = await lines.previewPriceLineMappings(c as never, { template_id: "T1", all_shared: true, all_suggested: true });
  assert.equal(c.calls.length, 0, "a preview saves nothing");
  assert.equal(preview.links_total, 1);
  assert.equal(preview.shared_links_total, 1, "one shared link for the group");
  assert.equal(preview.shared_links?.[0].our_rows.length, 3);
  assert.deepEqual(preview.shared_rows_in_other_products, ["Rana stool"]);
  assert.ok(preview.preview_token);
  await assert.rejects(lines.applyPriceLineMappings(c as never, { template_id: "T1", all_shared: true, all_suggested: true, preview_token: preview.preview_token!, confirmed: false }));
  await lines.applyPriceLineMappings(c as never, { template_id: "T1", all_shared: true, all_suggested: true, preview_token: preview.preview_token!, confirmed: true });
  assert.equal(c.calls.length, 1, "ONE save for both kinds of link");
  const bindings = (c.calls[0].args as { p_bindings: Array<{ kind: string; target_keys: string[]; baseline_snapshot: unknown[] }> }).p_bindings;
  const sharedRow = bindings.find((item) => item.kind === "shared")!;
  assert.deepEqual(sharedRow.target_keys, ["s1", "s2", "s3"], "exactly the matcher's rows");
  assert.equal(sharedRow.baseline_snapshot.length, 3);
  assert.equal(bindings.filter((item) => item.kind === "alias").length, 1);
  // Same as the window's own save (popup): the same proposal shape.
  const popup = readFileSync("components/quotations/supplier-price-lines-popup.tsx", "utf8");
  assert.match(popup, /kind: "shared", target_keys: shared\.targets\.map\(\(item\) => item\.key\), expected_targets: shared\.targets\.map\(\(item\) => \(\{ key: item\.key, pricing_version: item\.pricingVersion, price: item\.price, currency: item\.currency \}\)\)/);
});

test("5: shared is refused for a line the window doesn't offer it for, when a row's price moved, or when rows no longer share one price", async () => {
  const rows = [{ key: "s1", price: 200 }, { key: "s2", price: 200 }];
  fixture = { sources: [source([sharedLine("G1", rows), line("ok", "same")])] };
  const refused = await lines.previewPriceLineMappings({} as never, { template_id: "T1", shared_lines: ["ok"] });
  assert.equal(refused.preview_token, null);
  assert.match(refused.problems.join(" "), /can't be mapped as shared/);
  const preview = await lines.previewPriceLineMappings({} as never, { template_id: "T1", shared_lines: ["G1"] });
  // The row's price changed after the preview: the token no longer matches, nothing is saved.
  fixture = { sources: [source([sharedLine("G1", [{ key: "s1", price: 210 }, { key: "s2", price: 200 }])])] };
  const c = client();
  await assert.rejects(lines.applyPriceLineMappings(c as never, { template_id: "T1", shared_lines: ["G1"], preview_token: preview.preview_token!, confirmed: true }), /changed after the preview/);
  assert.equal(c.calls.length, 0);
  // Live rows drifted apart since the lines were read: the window's own check (supplierBindingRows) refuses.
  fixture = { sources: [source([sharedLine("G1", rows)])] };
  targets = [target("s1", 200), target("s2", 220)];
  const again = await lines.previewPriceLineMappings({} as never, { template_id: "T1", shared_lines: ["G1"] });
  await assert.rejects(lines.applyPriceLineMappings(c as never, { template_id: "T1", shared_lines: ["G1"], preview_token: again.preview_token!, confirmed: true }));
  assert.equal(c.calls.length, 0);
});

test("5: without shared links the preview token is exactly as before", () => {
  const planned = [{ line: line("A", "needs_mapping"), mapping: mapping("r1", 120), row: "r1" }];
  assert.equal(lines.mappingToken("T1", "S1", planned), lines.mappingToken("T1", "S1", planned, []));
});
