/* eslint-disable @typescript-eslint/no-explicit-any -- loose reads of the tools/list result */
import assert from "node:assert/strict";
import test, { mock } from "node:test";

mock.module("server-only", { defaultExport: {} });
const { handleMcpRequest } = await import("./handler");

const jwt = (claims: Record<string, unknown>) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
function client(role: string) {
  return {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
    from() {
      const rows = [{ id: "u1", full_name: "Test Person", email: "t@example.test", role, account_status: "active" }];
      const chain: Record<string, unknown> = {};
      for (const name of ["select", "order", "limit", "range", "or", "in", "ilike", "is", "not", "returns", "eq"]) chain[name] = () => chain;
      chain.maybeSingle = async () => ({ data: rows[0], error: null });
      chain.then = (done: (value: unknown) => unknown) => done({ data: rows, count: rows.length, error: null });
      return chain;
    },
  };
}
async function toolsList(role: string) {
  const response = await handleMcpRequest(new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${jwt({ sub: "u1", client_id: "c1" })}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  }), { enabled: true, requireClientId: true, createClient: () => client(role) as never });
  const text = await response.text();
  const json = text.trimStart().startsWith("{") ? text : text.split("\n").find((line) => line.startsWith("data:"))!.slice(5);
  return JSON.parse(json).result.tools as any[];
}

test("tools/list shows the cabinet width operations in edit_template_update_draft's input schema", async () => {
  const tool = (await toolsList("admin_manager")).find((entry) => entry.name === "edit_template_update_draft");
  const schema = JSON.stringify(tool.inputSchema);
  for (const op of ["set_width_check", "set_cabinet_widths"]) assert.ok(schema.includes(`"${op}"`), `${op} is listed`);
});

test("set_cabinet_widths turns a few widths into the group's whole width check; mm null clears one", async () => {
  const { resolveCabinetWidthsPatch, applyTemplateChangePatches } = await import("../products/template-change-patches");
  const current = { sum_group_ids: ["lowcab", "addlow"], span_mm: { r056: 900, x044: 450 }, required_span_mm: { s599: 900 } };
  const patch = resolveCabinetWidthsPatch({ op: "set_cabinet_widths", group_id: "topsides", widths: [{ row_id: "r044", mm: 450 }, { row_id: "x044", mm: null }], top_widths: [{ item_id: "s603", mm: 2700 }] }, current);
  assert.deepEqual(patch, { op: "set_width_check", group_id: "topsides", width_check: { sum_group_ids: ["lowcab", "addlow"], span_mm: { r056: 900, r044: 450 }, required_span_mm: { s599: 900, s603: 2700 } } });
  const fresh = resolveCabinetWidthsPatch({ op: "set_cabinet_widths", group_id: "topsides", sum_group_ids: ["lowcab"], widths: [{ row_id: "r056", mm: 900 }], top_widths: [{ item_id: "s599", mm: 900 }] }, null);
  assert.deepEqual(fresh.width_check, { sum_group_ids: ["lowcab"], span_mm: { r056: 900 }, required_span_mm: { s599: 900 } });
  assert.equal(resolveCabinetWidthsPatch({ op: "set_cabinet_widths", group_id: "topsides", sum_group_ids: [], widths: [{ row_id: "r056", mm: null }], top_widths: [{ item_id: "s599", mm: null }] }, fresh.width_check).width_check, null);
  // The review line shows current and new values with what changed.
  const { productTemplateFormSmartWorkspace } = await import("../products/product-template-form-smart-workspace");
  const { eliteTemplate } = await import("../products/testing/elite-cabinets-fixture");
  const template = eliteTemplate();
  const workspace = productTemplateFormSmartWorkspace({ desking_size_pricing: "[]", category_pricing: "[]", modular_item_pricing: "[]", currency: "EUR", variant_pricing: JSON.stringify(template.variant_pricing), accessory_pricing: JSON.stringify(template.accessory_pricing) } as never, template as never);
  const { lines, refused } = applyTemplateChangePatches(structuredClone(workspace.draft) as never, [patch]);
  assert.deepEqual(refused, []);
  assert.match(String(lines[0].new), /^adds lowcab \+ addlow; 2 cabinet widths; 2 tops 90-270 cm\. Changed: r056 900 mm, r044 450 mm, s599 900 mm, s603 2700 mm$/);
});

test("the storage cabinets setup guide documents widthCheck", async () => {
  const { setupGuide } = await import("./products");
  const all = [1, 2, 3, 4, 5, 6].map((part) => { try { return setupGuide({ focus: "storage_cabinets", part }); } catch { return ""; } }).join("\n");
  assert.match(all, /widthCheck/);
  assert.match(all, /required_span_mm/);
});
