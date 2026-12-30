/* eslint-disable @typescript-eslint/no-explicit-any -- loose reads of tool results in tests */
import assert from "node:assert/strict";
import test from "node:test";
import { simulateConfigurationTool } from "./simulate.js";
import { lockersTemplate } from "../products/testing/universal-lockers-fixture.js";
import { TEMPLATE_CHANGES_MODE } from "../products/template-change-patches.js";

const TEMPLATE_ID = "39631be2-818d-4e95-8c25-e309351ff45d";
const DRAFT_ID = "22222222-2222-4222-8222-222222222222";

/** Read-only fake: every table answers selects; nothing can be written. */
function client(template: Record<string, unknown>, draft: Record<string, unknown> | null = null) {
  const tables: Record<string, { one: unknown; many: unknown[] }> = {
    product_templates: { one: template, many: [] },
    product_components: { one: null, many: [] },
    product_template_linked_families: { one: null, many: [] },
    mcp_drafts: { one: draft, many: [] },
  };
  const from = (table: string) => {
    const rows = tables[table] ?? { one: null, many: [] };
    const query: any = { select: () => query, eq: () => query, in: () => query, order: () => query, maybeSingle: async () => ({ data: rows.one, error: null }), then: (resolve: (value: unknown) => void) => resolve({ data: rows.many, error: null }) };
    return query;
  };
  return { from } as never;
}

test("simulate_configuration on the saved product runs the quotation's price check too", async () => {
  const result = await simulateConfigurationTool(client(lockersTemplate("suggested")), { template_id: TEMPLATE_ID, modular_quantities: { l482: 3 }, ticks: [{ item_id: "a548", quantity: 6 }] }) as any;
  assert.equal(result.name, "Universal Lockers");
  assert.equal(result.ticks[0].quantity, 6);
  assert.deepEqual(result.price.totals, [{ currency: "EUR", amount: 486 }]);
  assert.deepEqual(result.quotation_price_check, { status: "priced", totals: [{ currency: "EUR", amount: 486 }] });
  assert.equal(result.accessory_quantities, undefined);
});

test("simulate_configuration tries a pending changes draft in memory", async () => {
  const fixedRules = lockersTemplate("fixed").accessory_pricing[0].conditional_configuration!.applicability;
  const draft = { id: DRAFT_ID, kind: "template_update", status: "pending", title: "Door rules", target_record_id: TEMPLATE_ID, payload: { mode: TEMPLATE_CHANGES_MODE, patches: [{ op: "set_applicability", group_id: "doors", rules: fixedRules }] } };
  const result = await simulateConfigurationTool(client(lockersTemplate("suggested"), draft), { template_id: TEMPLATE_ID, draft_id: DRAFT_ID, modular_quantities: { l482: 3 }, ticks: [{ item_id: "a548" }] }) as any;
  assert.deepEqual(result.draft, { draft_id: DRAFT_ID, title: "Door rules", used: ["set_applicability doors"] });
  assert.equal(result.groups.find((group: any) => group.group_id === "doors").fixed_quantity, 6);
  assert.equal(result.ticks[0].quantity, 1);
  assert.equal(result.ticks[0].editable, false);
  assert.equal(result.add_to_local_workspace.enabled, false);
  assert.match(String(result.quotation_price_check), /Not run with a draft/);
});

test("simulate_configuration refuses drafts it can't apply", async () => {
  const base = { id: DRAFT_ID, kind: "template_update", status: "pending", title: "x", target_record_id: TEMPLATE_ID, payload: { mode: TEMPLATE_CHANGES_MODE, patches: [] } };
  await assert.rejects(simulateConfigurationTool(client(lockersTemplate(), { ...base, payload: { template: {} } }), { template_id: TEMPLATE_ID, draft_id: DRAFT_ID }), /whole product JSON/);
  await assert.rejects(simulateConfigurationTool(client(lockersTemplate(), { ...base, target_record_id: "other" }), { template_id: TEMPLATE_ID, draft_id: DRAFT_ID }), /another product/);
  await assert.rejects(simulateConfigurationTool(client(lockersTemplate(), { ...base, status: "applied" }), { template_id: TEMPLATE_ID, draft_id: DRAFT_ID }), /no longer pending/);
});

test("simulate_configuration is a read-only connector tool for product library roles", async () => {
  const { readFileSync } = await import("node:fs");
  const tools = readFileSync(new URL("./tools.ts", import.meta.url), "utf8");
  const block = tools.slice(tools.indexOf('name: "simulate_configuration"'), tools.indexOf("run: simulateConfigurationTool"));
  assert.ok(block.includes("allowed: canManageProductLibrary"));
  assert.ok(!block.includes("writes: true"));
  const source = readFileSync(new URL("./simulate.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\.(insert|update|upsert|delete)\(|\.rpc\(|createAdminClient|service_role/);
});
