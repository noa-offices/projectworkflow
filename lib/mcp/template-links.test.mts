import assert from "node:assert/strict";
import test from "node:test";
import { applyTemplateLinks, getTemplateLinks, linksToken, previewTemplateLinks } from "./template-links";

// A fake Supabase client: rows by table, filtered by .in(column, ids); every rpc call is recorded.
type Row = Record<string, unknown>;
function client(tables: Record<string, Row[]>, rpcAnswer: { data: unknown; error: unknown } = { data: { change_id: "C1", links_changed: 1 }, error: null }) {
  const calls: Array<{ name: string; args: unknown }> = [];
  const from = (table: string) => {
    let rows = [...(tables[table] ?? [])];
    const query = {
      select: () => query,
      in: (column: string, ids: string[]) => { rows = rows.filter((row) => ids.includes(row[column] as string)); return query; },
      order: () => query,
      then: (resolve: (value: { data: Row[]; error: null }) => void) => resolve({ data: rows, error: null }),
    };
    return query;
  };
  return { calls, from, rpc: async (name: string, args: unknown) => { calls.push({ name, args }); return rpcAnswer; } } as never as import("@supabase/supabase-js").SupabaseClient & { calls: typeof calls };
}

const template = (id: string, name: string, brand = "LAS", active = true) => ({ id, template_name: name, brand_id: brand, is_active: active, lifecycle_status: active ? "active" : "archived" });
const link = (id: string, parent: string, child: string, extra: Row = {}) => ({
  id, parent_template_id: parent, linked_template_id: child, label: null, is_required: false, allow_multiple: true, add_to_parent_price: true,
  append_to_specification: true, default_qty: 0, sort_order: 0, is_active: true, updated_at: "2026-11-25T08:02:05.833076+00:00", ...extra,
});
const base = () => ({
  product_templates: [template("W1", "Oxi_L"), template("W2", "Oxi_Q"), template("P", "Universal Pedestals"), template("S", "universal Screen"), template("C", "Mobile Pedestal", "COLAN"), template("X", "Old desk", "LAS", false)],
  brands: [{ id: "LAS", name: "LAS MOBILI" }, { id: "COLAN", name: "COLAN" }],
  product_template_linked_families: [link("L1", "W1", "S"), link("L2", "W2", "P", { is_active: false, updated_at: "2026-10-01T00:00:00+00:00" })],
});

test("get_template_links: links that are on and switched off, with the form's options", async () => {
  const result = await getTemplateLinks(client(base()), { template_ids: ["W1", "W2"] });
  assert.equal(result.products[0].links?.[0].linked_product, "universal Screen");
  assert.equal(result.products[0].links?.[0].several_allowed, true);
  assert.deepEqual(result.products[1].links, []);
  assert.equal(result.products[1].switched_off_links?.[0].linked_product, "Universal Pedestals");
});

test("preview add: the Product Setup form's defaults, before and after, and a token; an old switched-off link comes back", async () => {
  const preview = await previewTemplateLinks(client(base()), { changes: [
    { action: "add", template_id: "W1", linked_template_id: "P" },
    { action: "add", template_id: "W2", linked_template_id: "P" },
  ] });
  assert.equal(preview.problems, undefined);
  assert.ok(preview.preview_token);
  assert.equal(preview.links[0].before, null);
  assert.deepEqual(preview.links[0].after, { label: null, required: false, several_allowed: true, price_added_to_line: true, spec_appended: true, default_qty: 0, sort_order: 0, on: true });
  assert.match(String(preview.links[1].note), /switched-off link on again/);
});

test("preview refuses: already linked, change of a link that is off, inactive product, self link, same pair twice", async () => {
  const preview = await previewTemplateLinks(client(base()), { changes: [
    { action: "add", template_id: "W1", linked_template_id: "S" },
    { action: "change", template_id: "W2", linked_template_id: "P", required: true },
    { action: "add", template_id: "X", linked_template_id: "P" },
    { action: "remove", template_id: "W1", linked_template_id: "W1" },
  ] });
  assert.equal(preview.problems?.length, 4);
  assert.equal(preview.preview_token, null);
  await assert.rejects(previewTemplateLinks(client(base()), { changes: [{ action: "add", template_id: "W1", linked_template_id: "P" }, { action: "add", template_id: "W1", linked_template_id: "P" }] }), /twice/);
});

test("another brand is allowed (as in Product Setup) but warned", async () => {
  const preview = await previewTemplateLinks(client(base()), { changes: [{ action: "add", template_id: "W1", linked_template_id: "C" }] });
  assert.ok(preview.preview_token);
  assert.match(String(preview.warnings?.[0]), /COLAN/);
});

test("change sends only the options given; remove only switches off", async () => {
  const fake = client(base());
  const changes = [{ action: "change" as const, template_id: "W1", linked_template_id: "S", required: true }];
  const preview = await previewTemplateLinks(fake, { changes });
  assert.equal(preview.links[0].after && (preview.links[0].after as Row).required, true);
  await applyTemplateLinks(fake, { changes, preview_token: preview.preview_token!, confirmed: true });
  assert.deepEqual(fake.calls[0], { name: "mcp_apply_template_links", args: { p_changes: [{ op: "change", parent_template_id: "W1", linked_template_id: "S", expect_updated_at: "2026-11-25T08:02:05.833076+00:00", is_required: true }] } });
  const remove = [{ action: "remove" as const, template_id: "W1", linked_template_id: "S" }];
  const removePreview = await previewTemplateLinks(fake, { changes: remove });
  assert.equal((removePreview.links[0].after as Row).on, false);
  await applyTemplateLinks(fake, { changes: remove, preview_token: removePreview.preview_token!, confirmed: true });
  assert.deepEqual(Object.keys((fake.calls[1].args as { p_changes: Row[] }).p_changes[0]), ["op", "parent_template_id", "linked_template_id", "expect_updated_at"]);
});

test("apply needs confirmed true and the same preview: a link saved since makes it refuse, and nothing is sent", async () => {
  const tables = base();
  const changes = [{ action: "add" as const, template_id: "W2", linked_template_id: "P" }];
  const preview = await previewTemplateLinks(client(tables), { changes });
  const fake = client(tables);
  await assert.rejects(applyTemplateLinks(fake, { changes, preview_token: preview.preview_token!, confirmed: false }), /confirmed true/);
  tables.product_template_linked_families[1].updated_at = "2026-12-28T12:00:00+00:00";
  await assert.rejects(applyTemplateLinks(fake, { changes, preview_token: preview.preview_token!, confirmed: true }), /changed after the preview/);
  assert.equal(fake.calls.length, 0);
});

test("the token does not depend on the order of the changes", () => {
  const a = { op: "add" as const, parent_template_id: "W1", linked_template_id: "P", expect_updated_at: null };
  const b = { op: "add" as const, parent_template_id: "W2", linked_template_id: "P", expect_updated_at: null };
  assert.equal(linksToken([a, b]), linksToken([b, a]));
});

test("default accessories: checked against the screen's required groups and the desk's rows, shown in the preview, sent to the RPC", async () => {
  const tables = base();
  const desk = tables.product_templates.find((row) => row.id === "W1") as Row;
  desk.variant_pricing = [{ id: "pdesk", items: [{ id: "r005", display_name: "P Desk W160 D70" }, { id: "pd70-067-n2", display_name: "P Bench 2 Persons W160 D145.2" }] }];
  const screen = tables.product_templates.find((row) => row.id === "S") as Row;
  screen.accessory_pricing = [
    { id: "front", group_name: "Front Stirrups", items: [{ id: "880", item_name: "Art.880" }, { id: "883", item_name: "Art.883" }, { id: "887", item_name: "Art.887" }],
      conditional_configuration: { applicability: [{ required: true, allowed_item_ids: ["880", "883"] }] } },
    { id: "raisers", group_name: "Glass raisers", items: [{ id: "raiser", item_name: "Raiser" }] },
  ];
  const rules = [{ group_id: "front", item_id: "883", parent_name_contains: "Bench" }, { group_id: "front", item_id: "880" }];
  const fake = client(tables);
  const preview = await previewTemplateLinks(fake, { changes: [{ action: "change", template_id: "W1", linked_template_id: "S", default_accessories: rules }] });
  assert.equal(preview.problems, undefined);
  assert.deepEqual((preview.links[0].after as Row).default_accessories, rules);
  assert.match(String((preview.links[0].default_accessories_check as string[])[0]), /Art\.883 for Front Stirrups, when row name has "Bench" \(1 of 2/);
  await applyTemplateLinks(fake, { changes: [{ action: "change", template_id: "W1", linked_template_id: "S", default_accessories: rules }], preview_token: preview.preview_token!, confirmed: true });
  assert.deepEqual((fake.calls[0].args as { p_changes: Row[] }).p_changes[0].default_accessories, rules);

  const bad = await previewTemplateLinks(client(tables), { changes: [{ action: "change", template_id: "W1", linked_template_id: "S", default_accessories: [
    { group_id: "raisers", item_id: "raiser" }, { group_id: "front", item_id: "887" }, { group_id: "front", item_id: "880", parent_group_ids: ["qdesk"] },
  ] }] });
  assert.equal(bad.preview_token, null);
  assert.deepEqual(bad.problems?.map((problem) => problem.problem.replace(/:.*/, "")), ["Default 1", "Default 2", "Default 3", "Default 3"]);
});
