// Local, read-only smoke test of the MCP endpoint against `npm run dev`.
// Put your own browser access token in MCP_TOKEN (never in a file), then:
//   node lib/mcp/local-test.mjs              lists the tools and runs each one once
//   node lib/mcp/local-test.mjs <tool> '<json arguments>'
const url = process.env.MCP_URL ?? "http://localhost:3000/api/mcp";
const host = new URL(url).hostname;
const token = process.env.MCP_TOKEN;
if (!token) throw new Error("Set MCP_TOKEN first.");
if (!["localhost", "127.0.0.1"].includes(host)) throw new Error("This script only talks to your own machine.");

async function rpc(method, params = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text}`);
  const json = text.trimStart().startsWith("{") ? text : text.split("\n").find((line) => line.startsWith("data:")).slice(5);
  return JSON.parse(json).result;
}

async function call(name, args = {}) {
  const result = await rpc("tools/call", { name, arguments: args });
  const text = result?.content?.[0]?.text ?? JSON.stringify(result);
  console.log(`\n=== ${name} ${JSON.stringify(args).slice(0, 120)}${result?.isError ? "  (ERROR)" : ""}\n${text.slice(0, 1200)}${text.length > 1200 ? `\n… ${text.length} characters in total` : ""}`);
  try { return JSON.parse(text); } catch { return undefined; }
}

const [name, json] = process.argv.slice(2);
if (name) {
  await call(name, json ? JSON.parse(json) : {});
} else {
  const tools = (await rpc("tools/list")).tools.map((tool) => tool.name);
  console.log("Tools:", tools.join(", "));
  const has = (tool) => tools.includes(tool);
  await call("whoami");
  if (has("list_brands")) {
    const brand = (await call("list_brands"))?.brands?.[0];
    await call("list_product_categories", brand ? { brand_id: brand.id } : {});
    const product = (await call("search_product_templates", brand ? { brand_id: brand.id } : {}))?.products?.[0];
    if (product) await call("get_product_template", { template_id: product.id });
    await call("get_product_setup_guide", { focus: "category_matrix" });
    await call("check_product_json", { json: JSON.stringify({ version: 1, template: { templateName: "Local test" }, defaultCurrency: "AED", pricing: { workstationRows: [], baseModelRows: [{ id: "r1", label: "Row", price: 100 }], priceMatrices: [], modularGroups: [] } }), ...(brand ? { brand_id: brand.id } : {}) });
  }
  if (has("search_quotations")) {
    const quotation = (await call("search_quotations"))?.quotations?.[0];
    if (quotation) await call("get_quotation_summary", { quotation_id: quotation.id });
  }
  if (has("get_project_payment_status")) {
    console.log("\nFor payments run:  node lib/mcp/local-test.mjs get_project_payment_status '{\"order_no\":\"<order number>\"}'");
  }
}
