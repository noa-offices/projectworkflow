import assert from "node:assert/strict";
import test, { mock } from "node:test";

mock.module("server-only", { defaultExport: {} });

const { handleMcpRequest } = await import("./handler");
const { isAllowedRedirectUri, isAllowedRedirectUrl, ALLOWED_REDIRECT_URIS, mcpEnabled } = await import("./config");
const { toolsForRole } = await import("./tools");
const { canSeeConnectGuide } = await import("./connect-guide");
const { splitIntoParts, setupGuide, getProductTemplate } = await import("./products");
const { checkProductJson } = await import("./product-json");
const { saveProductDraft, discardDraft } = await import("./drafts");
const { getPriceUpdateKit, checkPriceUpdateJson, savePriceUpdateDraft } = await import("./prices");
const { signedInDestination, loginPath } = await import("../auth-redirect");

type Row = Record<string, unknown>;

/** A read-only stand-in for supabase-js: `eq` filters rows, every write method is absent, so a write would throw. */
function fakeClient(tables: Record<string, Row[]>, userId: string | null = "u1") {
  return {
    auth: {
      getUser: async () => userId
        ? { data: { user: { id: userId } }, error: null }
        : { data: { user: null }, error: { message: "bad jwt" } },
    },
    from(table: string) {
      let rows = tables[table] ?? [];
      const chain: Record<string, unknown> = {};
      for (const name of ["select", "order", "limit", "range", "or", "in", "ilike", "is", "not", "returns"]) chain[name] = () => chain;
      chain.eq = (column: string, value: unknown) => { rows = rows.filter((row) => row[column] === undefined || row[column] === value); return chain; };
      chain.maybeSingle = async () => ({ data: rows[0] ?? null, error: null });
      chain.then = (done: (value: unknown) => unknown) => done({ data: rows, count: rows.length, error: null });
      return chain;
    },
  };
}

const jwt = (claims: Row) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
const CONNECTOR = jwt({ sub: "u1", client_id: "c1" });
const BROWSER = jwt({ sub: "u1" });
const profile = (role: string, account_status = "active") => ({ id: "u1", full_name: "Test Person", email: "t@example.test", role, account_status });

function deps(role = "admin_manager", options: { status?: string; userId?: string | null; enabled?: boolean; requireClientId?: boolean } = {}) {
  return {
    enabled: options.enabled ?? true,
    requireClientId: options.requireClientId ?? true,
    createClient: () => fakeClient({ profiles: [profile(role, options.status)] }, options.userId === undefined ? "u1" : options.userId) as never,
  };
}

function rpc(method: string, params: Row = {}, token: string | null = CONNECTOR) {
  return new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
}

async function result(response: Response) {
  const text = await response.text();
  const json = text.trimStart().startsWith("{") ? text : text.split("\n").find((line) => line.startsWith("data:"))!.slice(5);
  return JSON.parse(json);
}

const listNames = async (role: string) => {
  const body = await result(await handleMcpRequest(rpc("tools/list"), deps(role)));
  return (body.result.tools as Array<{ name: string }>).map((tool) => tool.name).sort();
};

test("kill switch off returns 404, and only the exact string true turns it on", async () => {
  assert.equal((await handleMcpRequest(rpc("tools/list"), deps("system_owner", { enabled: false }))).status, 404);
  assert.equal(mcpEnabled({ MCP_ENABLED: "true" }), true);
  for (const value of [undefined, "TRUE", "1", "yes", ""]) assert.equal(mcpEnabled({ MCP_ENABLED: value }), false);
});

test("a missing or invalid token is 401 and points at the resource metadata", async () => {
  for (const response of [
    await handleMcpRequest(rpc("tools/list", {}, null), deps()),
    await handleMcpRequest(rpc("tools/list"), deps("system_owner", { userId: null })),
  ]) {
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("www-authenticate"), 'Bearer resource_metadata="https://erp.noaoffices.com/.well-known/oauth-protected-resource"');
  }
});

test("production refuses a browser session token; local development accepts it", async () => {
  assert.equal((await handleMcpRequest(rpc("tools/list", {}, BROWSER), deps())).status, 401);
  assert.equal((await handleMcpRequest(rpc("tools/list", {}, BROWSER), deps("system_owner", { requireClientId: false }))).status, 200);
});

test("a signed-in GET is answered at once with 405, not held open", async () => {
  const response = await handleMcpRequest(new Request("http://localhost/api/mcp", { method: "GET", headers: { authorization: `Bearer ${CONNECTOR}`, accept: "text/event-stream" } }), deps());
  assert.equal(response.status, 405);
});

test("answers are plain JSON, not an event stream that can stay open", async () => {
  const response = await handleMcpRequest(rpc("tools/list"), deps());
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /application\/json/);
});

test("an inactive account is refused", async () => {
  for (const status of ["disabled", "pending"]) {
    assert.equal((await handleMcpRequest(rpc("tools/list"), deps("system_owner", { status }))).status, 403);
  }
});

test("tools are gated by role", async () => {
  const all = [
    "apply_brand_price_check", "apply_quotation_edit", "attach_draft_image", "attach_quote_image", "check_price_update_json", "check_product_json", "discard_draft", "find_clients", "find_finishes", "find_quote_products", "get_brand_price_lines", "get_client_history", "get_draft_image_upload_links", "get_line_product_images", "get_price_update_kit", "get_product_draft", "get_product_photos", "get_product_setup_guide", "get_product_template", "get_project_payment_status",
    "get_quotation_guide", "get_quotation_lines", "get_quotation_summary", "get_quote_image_upload_link", "link_material_group", "list_brands", "list_claude_changes", "list_material_groups", "list_my_drafts", "list_price_list_files", "list_price_update_status", "list_product_categories", "preview_brand_price_check_apply", "preview_material_link", "preview_quotation_edit", "price_quote_item", "save_brand_price_check_draft", "save_layout_changes", "save_line_replacement", "save_material_batch_draft", "save_price_update_draft", "save_product_draft", "save_quote_picks_draft", "search_price_list", "search_product_templates", "search_quotations", "undo_claude_change", "undo_quotation_edit", "whoami",
  ];
  const applyTools = ["apply_brand_price_check", "link_material_group", "list_claude_changes", "preview_brand_price_check_apply", "preview_material_link", "undo_claude_change"];
  const priceTools = ["check_price_update_json", "get_brand_price_lines", "get_price_update_kit", "list_price_update_status", "save_brand_price_check_draft", "save_price_update_draft"];
  const withoutPayments = all.filter((name) => name !== "get_project_payment_status" && !applyTools.includes(name));
  const withoutPaymentsOrPrices = withoutPayments.filter((name) => !priceTools.includes(name));
  assert.deepEqual(await listNames("system_owner"), all);
  assert.deepEqual(await listNames("admin_manager"), all);
  for (const role of ["procurement_manager", "designer"]) assert.deepEqual(await listNames(role), withoutPayments, role);
  for (const role of ["sales_designer", "sales_coordinator"]) assert.deepEqual(await listNames(role), withoutPaymentsOrPrices, role);
  for (const role of ["warehouse_staff", "viewer"]) assert.deepEqual(await listNames(role), ["whoami"], role);
  assert.equal(toolsForRole(null).length, 1);
});

test("a tool outside the role cannot be called by name", async () => {
  const body = await result(await handleMcpRequest(rpc("tools/call", { name: "list_brands", arguments: {} }), deps("viewer")));
  assert.ok(body.error || body.result.isError);
});

test("a tool call is logged with user, tool and outcome only", async () => {
  const lines: unknown[][] = [];
  const info = mock.method(console, "info", (...args: unknown[]) => { lines.push(args); });
  await handleMcpRequest(rpc("tools/call", { name: "whoami", arguments: {} }), deps("viewer"));
  info.mock.restore();
  assert.deepEqual(lines, [["[mcp] tool", { userId: "u1", tool: "whoami", ok: true }]]);
});

test("only Claude's and ChatGPT's redirect addresses are accepted", () => {
  assert.deepEqual([...ALLOWED_REDIRECT_URIS], [
    "https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback",
    "https://chatgpt.com/connector_platform_oauth_redirect",
  ]);
  for (const uri of [
    "https://claude.ai/api/mcp/auth_callback", "https://chatgpt.com/connector_platform_oauth_redirect",
    "https://chatgpt.com/connector/oauth/abc123_XY-z",
  ]) assert.equal(isAllowedRedirectUri(uri), true, uri);
  for (const uri of [
    "https://claude.ai.evil.test/api/mcp/auth_callback", "http://claude.ai/api/mcp/auth_callback",
    "https://claude.ai/api/mcp/auth_callback?x=1", "http://localhost:3118/callback", "", "not a url",
    "http://chatgpt.com/connector/oauth/abc", "https://chatgpt.com.evil.test/connector/oauth/abc",
    "https://evil.chatgpt.com/connector/oauth/abc", "https://chatgpt.com/connector/oauth/",
    "https://chatgpt.com/connector/oauth/abc/def", "https://chatgpt.com/connector/oauth/abc?x=1",
    "https://chatgpt.com/connector/oauth/abc#x", "https://chatgpt.com/connector/oauth/a.b",
    "https://chatgpt.com/connector/oauth/%2e%2e", "https://chatgpt.com:8443/connector/oauth/abc",
    "https://chatgpt.com/connector_platform_oauth_redirect/x",
  ]) assert.equal(isAllowedRedirectUri(uri), false, uri);
  for (const url of [
    "https://claude.com/api/mcp/auth_callback?code=abc&state=def",
    "https://chatgpt.com/connector_platform_oauth_redirect?code=abc&state=def&iss=x",
    "https://chatgpt.com/connector/oauth/abc123?code=abc&state=def",
  ]) assert.equal(isAllowedRedirectUrl(url), true, url);
  for (const url of [
    "https://evil.test/api/mcp/auth_callback?code=abc", "https://claude.ai@evil.test/api/mcp/auth_callback",
    "https://user@claude.ai/api/mcp/auth_callback", "https://claude.ai/other",
    "https://user@chatgpt.com/connector/oauth/abc?code=1",
    "https://chatgpt.com/other?code=1",
  ]) assert.equal(isAllowedRedirectUrl(url), false, url);
});

test("only owner and admin managers see the Connect AI assistant page for now", () => {
  for (const role of ["system_owner", "admin_manager"]) assert.equal(canSeeConnectGuide(role), true, role);
  for (const role of ["procurement_manager", "sales_designer", "sales_coordinator", "designer", "viewer", "warehouse_staff", "", null, undefined]) assert.equal(canSeeConnectGuide(role), false, String(role));
});

test("the setup guide returns one focus in parts, never whole", () => {
  const text = `${"a".repeat(20_000)}\n${"b".repeat(20_000)}\n${"c".repeat(70_000)}`;
  const parts = splitIntoParts(text);
  assert.equal(parts.join(""), text);
  assert.ok(parts.every((part) => part.length <= 30_000));

  const first = setupGuide({ focus: "modular" });
  assert.match(first, /^PART 1 OF \d+/);
  assert.ok(first.length < 31_000);
  assert.throws(() => setupGuide({ focus: "full" }), /focus/i);
  assert.throws(() => setupGuide({}), /focus/i);
  assert.throws(() => setupGuide({ focus: "modular", part: 99 }), /part/i);
  assert.match(setupGuide({ planning_focus: "general" }), /^PART 1 OF \d+/);
});

const TEMPLATE = {
  id: "11111111-1111-4111-8111-111111111111", template_name: "Test Chair", brand_id: "b1", is_active: true, currency: "AED",
  variant_pricing: { columns: ["A", "B"], base_price: 1200, rows: [{ label: "Chair", price: 950, unit_cost: "700" }] },
};

test("get_product_template includes price amounts only when the role may see prices", async () => {
  const client = fakeClient({ product_templates: [TEMPLATE] });
  const without = await getProductTemplate(client as never, { template_id: TEMPLATE.id });
  assert.equal(without.prices_included, false);
  assert.doesNotMatch(JSON.stringify(without.pricing), /950|1200|700/);

  const withPrices = await getProductTemplate(client as never, { template_id: TEMPLATE.id }, true);
  assert.equal(withPrices.prices_included, true);
  assert.match(JSON.stringify(withPrices.pricing), /1200/);
  assert.match(JSON.stringify(withPrices.pricing), /950/);
});

test("get_product_template through the endpoint shows prices to price-visible roles and refuses the rest", async () => {
  const call = async (role: string) => {
    const roleDeps = { ...deps(role), createClient: () => fakeClient({ profiles: [profile(role)], product_templates: [TEMPLATE] }) as never };
    return result(await handleMcpRequest(rpc("tools/call", { name: "get_product_template", arguments: { template_id: TEMPLATE.id } }), roleDeps));
  };
  for (const role of ["system_owner", "admin_manager", "procurement_manager", "sales_designer", "sales_coordinator", "designer"]) {
    const body = await call(role);
    assert.match(JSON.stringify(body), /950/, role);
  }
  for (const role of ["warehouse_staff", "viewer"]) {
    const body = await call(role);
    assert.ok(body.error || body.result.isError, role);
    assert.doesNotMatch(JSON.stringify(body), /950/, role);
  }
});

const goodJson = JSON.stringify({
  version: 1,
  template: { templateName: "Test Chair" },
  defaultCurrency: "AED",
  pricing: { workstationRows: [], baseModelRows: [{ id: "r1", label: "Chair", price: 100 }], priceMatrices: [], modularGroups: [] },
});

test("check_product_json accepts a good draft and reports a duplicate name, writing nothing", async () => {
  const client = fakeClient({ product_templates: [{ id: "t1", template_name: "Test Chair", brand_id: "b1" }] });
  const checked = await checkProductJson(client as never, { json: goodJson, brand_id: "b1" });
  assert.equal(checked.status, "ok", JSON.stringify(checked));
  assert.equal(checked.summary?.base_model_rows, 1);
  assert.ok(checked.warnings.some((warning) => /already/i.test(warning.message)), JSON.stringify(checked.warnings));
});

test("check_product_json blocks broken JSON and an invalid draft", async () => {
  const broken = await checkProductJson(fakeClient({}) as never, { json: "{ nope" });
  assert.equal(broken.status, "blocked");
  assert.ok(broken.blocking.length > 0);
  const invalid = await checkProductJson(fakeClient({}) as never, { json: "{\"version\":99}" });
  assert.equal(invalid.status, "blocked");
  assert.ok(invalid.blocking.length > 0);
});

test("save_product_draft refuses JSON that fails the checks and never calls the database write", async () => {
  const calls: unknown[] = [];
  const client = { ...fakeClient({}), rpc: async (...args: unknown[]) => { calls.push(args); return { data: "d1", error: null }; } };
  const saved = await saveProductDraft(client as never, { json: "{\"version\":99}" });
  assert.equal(saved.saved, false);
  assert.equal(calls.length, 0);
});

test("save_product_draft saves good JSON through the draft function only and returns the link", async () => {
  const calls: Array<[string, Row]> = [];
  const client = { ...fakeClient({}), rpc: async (name: string, params: Row) => { calls.push([name, params]); return { data: "11111111-2222-4333-8444-555555555555", error: null }; } };
  const saved = await saveProductDraft(client as never, { json: goodJson, brand_id: "b1" });
  assert.equal(saved.saved, true, JSON.stringify(saved));
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "mcp_save_draft");
  assert.equal(calls[0][1].p_kind, "product_template");
  assert.equal(calls[0][1].p_title, "Test Chair");
  assert.deepEqual(calls[0][1].p_payload, JSON.parse(goodJson));
  assert.ok(saved.saved && saved.open_link.endsWith("mcpDraft=11111111-2222-4333-8444-555555555555"));
});

test("save_product_draft keeps valid image hints beside the product JSON and drops broken ones", async () => {
  const calls: Array<[string, Row]> = [];
  const client = { ...fakeClient({}), rpc: async (name: string, params: Row) => { calls.push([name, params]); return { data: "33333333-3333-4333-8333-333333333333", error: null }; } };
  const saved = await saveProductDraft(client as never, { json: goodJson, image_hints: [{ rowId: "r1", page: 2, box: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 } }, { rowId: "r2", page: 0, box: { x: 0, y: 0, width: 1, height: 1 } }] });
  assert.equal(saved.saved, true, JSON.stringify(saved));
  assert.ok(saved.saved && saved.image_hints_saved === 1 && saved.image_hints_dropped === 1);
  const payload = calls[0][1].p_payload as Row;
  assert.deepEqual(payload.imageHints, [{ rowId: "r1", page: 2, box: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 } }]);
  assert.equal((payload.template as Row).templateName, "Test Chair");
});

test("discard_draft only ever asks for discarded, and passes on the database's refusal plainly", async () => {
  const calls: Array<[string, Row]> = [];
  const ok = { rpc: async (name: string, params: Row) => { calls.push([name, params]); return { data: "d1", error: null }; } };
  assert.deepEqual(await discardDraft(ok as never, { draft_id: "d1" }), { discarded: true, draft_id: "d1" });
  assert.deepEqual(calls[0], ["mcp_set_draft_status", { p_draft_id: "d1", p_status: "discarded" }]);
  const refused = { rpc: async () => ({ data: null, error: { message: "Draft not found, not yours, or no longer pending.", code: "P0001" } }) };
  await assert.rejects(discardDraft(refused as never, { draft_id: "d2" }), /Draft not found/);
});

const pricedTemplate = {
  id: "11111111-1111-4111-8111-111111111111", brand_id: "b1", template_name: "Desk", currency: "AED", pricing_version: 3,
  variant_pricing: [{ id: "desks", pricing_type: "base_model_group", group_name: "Desks", is_active: true, sort_order: 0, items: [{ id: "1AF003", variant_name: "Desk", price: 100 }] }],
  desking_size_pricing: [], category_pricing: [], accessory_pricing: [],
};

test("price tools: the kit round-trips, a changed price is reported old to new, and only a passing change is saved as a draft", async () => {
  const client = fakeClient({ product_templates: [pricedTemplate] });
  const kit = await getPriceUpdateKit(client as never, { template_id: pricedTemplate.id });
  const unchanged = await checkPriceUpdateJson(client as never, { template_id: pricedTemplate.id, json: kit.current_template_json });
  assert.equal(unchanged.status, "blocked", JSON.stringify(unchanged));
  const raised = kit.current_template_json.replace('"price":100', '"price":120');
  assert.notEqual(raised, kit.current_template_json, kit.current_template_json);
  const checked = await checkPriceUpdateJson(client as never, { template_id: pricedTemplate.id, json: raised });
  assert.equal(checked.status, "ok", JSON.stringify(checked));
  assert.ok("changed_prices" in checked && checked.changed_prices.some((line) => line.old_price === 100 && line.new_price === 120), JSON.stringify(checked));
  const calls: Array<[string, Row]> = [];
  const writer = { ...client, rpc: async (name: string, params: Row) => { calls.push([name, params]); return { data: "22222222-2222-4222-8222-222222222222", error: null }; } };
  const saved = await savePriceUpdateDraft(writer as never, { template_id: pricedTemplate.id, json: raised });
  assert.equal(saved.saved, true, JSON.stringify(saved));
  assert.equal(calls[0][0], "mcp_save_draft");
  assert.equal(calls[0][1].p_kind, "template_price_update");
  assert.equal(calls[0][1].p_target_record_id, pricedTemplate.id);
  const refused = await savePriceUpdateDraft(writer as never, { template_id: pricedTemplate.id, json: kit.current_template_json });
  assert.equal(refused.saved, false);
  assert.equal(calls.length, 1);
});

test("sign-in returns to a safe next path and otherwise goes to the dashboard as before", () => {
  assert.equal(signedInDestination("/oauth/consent?authorization_id=abc"), "/oauth/consent?authorization_id=abc");
  for (const value of ["", null, undefined, "/", "https://evil.test", "//evil.test", "/%2F%2Fevil.test"]) {
    assert.equal(signedInDestination(value), "/dashboard", String(value));
  }
  assert.equal(loginPath("Invalid email or password.", ""), "/login?message=Invalid%20email%20or%20password.");
  assert.equal(loginPath("Nope", "/oauth/consent?authorization_id=abc"), "/login?message=Nope&next=%2Foauth%2Fconsent%3Fauthorization_id%3Dabc");
});
