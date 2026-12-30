import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { mock } from "node:test";
mock.module("server-only", { defaultExport: {} });
const { applyMaterialSwatches, applyTemplateLifecycle, previewMaterialSwatches, previewTemplateLifecycle } = await import("./finishing");
const { mcpDraftImageObjectName } = await import("../products/mcp-draft-images");
const { toolsForRole } = await import("./tools");

type Row = Record<string, unknown>;
// A small stand-in for the Supabase client: filters by eq/in, records rpc calls and uploads.
function fake(tables: Record<string, Row[]>, files: string[] = []) {
  const calls: Array<{ name: string; args: unknown }> = [];
  const uploads: string[] = [];
  const query = (table: string) => {
    let rows = [...(tables[table] ?? [])];
    const api = {
      select: () => api,
      eq: (key: string, value: unknown) => { rows = rows.filter((row) => row[key] === value); return api; },
      in: (key: string, values: unknown[]) => { rows = rows.filter((row) => values.includes(row[key])); return api; },
      or: () => api,
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then: (resolve: (value: { data: Row[]; error: null }) => void) => resolve({ data: rows, error: null }),
    };
    return api;
  };
  return {
    calls, uploads,
    from: query,
    rpc: async (name: string, args: unknown) => { calls.push({ name, args }); return { data: { change_id: "C1", changed: 1, replaced: 1, draft_closed: true }, error: null }; },
    storage: { from: () => ({
      list: async () => ({ data: files.map((name) => ({ name })), error: null }),
      download: async () => ({ data: new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" }), error: null }),
      upload: async (path: string) => { uploads.push(path); return { data: { path }, error: null }; },
    }) },
  };
}

const templates = () => ({ product_templates: [{ id: "T1", template_name: "Old desk", is_active: true, lifecycle_status: "active", updated_at: "2026-12-01T00:00:00Z" }, { id: "T2", template_name: "Gone chair", is_active: false, lifecycle_status: "archived", updated_at: "2026-12-02T00:00:00Z" }], product_template_linked_families: [] });

test("status: preview shows now and after, refuses a status it already has, and saves nothing", async () => {
  const c = fake(templates());
  const preview = await previewTemplateLifecycle(c as never, { changes: [{ template_id: "T1", status: "archived" }, { template_id: "T2", status: "archived" }] });
  assert.equal(preview.preview_token, null);
  assert.match(preview.problems.join(" "), /Gone chair: already Archive/);
  const ok = await previewTemplateLifecycle(c as never, { changes: [{ template_id: "T1", status: "archived" }] });
  assert.deepEqual(ok.changes.map((item) => [item.now, item.after]), [["Active", "Archive"]]);
  assert.ok(ok.preview_token);
  assert.equal(c.calls.length, 0);
});

test("status: apply only with confirmed true and the same token; one call with the version seen", async () => {
  const tables = templates();
  const c = fake(tables);
  const changes = [{ template_id: "T1", status: "discontinued" as const }];
  const preview = await previewTemplateLifecycle(c as never, { changes });
  await assert.rejects(applyTemplateLifecycle(c as never, { changes, preview_token: preview.preview_token!, confirmed: false }));
  tables.product_templates[0].updated_at = "2026-12-30T00:00:00Z";
  await assert.rejects(applyTemplateLifecycle(c as never, { changes, preview_token: preview.preview_token!, confirmed: true }), /saved after the preview/);
  tables.product_templates[0].updated_at = "2026-12-01T00:00:00Z";
  await applyTemplateLifecycle(c as never, { changes, preview_token: preview.preview_token!, confirmed: true });
  assert.deepEqual(c.calls, [{ name: "mcp_set_template_lifecycle", args: { p_items: [{ template_id: "T1", status: "discontinued", expect_updated_at: "2026-12-01T00:00:00Z" }] } }]);
});

const swatchTables = () => ({
  mcp_drafts: [{ id: "D1", kind: "material_batch", status: "pending", created_by: "U1", payload: { brand_id: "B1", group_id: "G1", materials: [], swatch_material_ids: ["M1", "M2"] } }],
  brand_materials: [{ id: "M1", brand_id: "B1", material_group_id: "G1", material_name: "Oak", material_code: "W01", image_url: "product-images:brand-materials/B1/G1/old.webp", is_active: true, updated_at: "2026-12-01T00:00:00Z" },
    { id: "M2", brand_id: "B1", material_group_id: "G1", material_name: "Walnut", material_code: "W02", image_url: null, is_active: true, updated_at: "2026-12-01T00:00:00Z" }],
});

test("swatches: preview lists materials with an uploaded @swatch image and those still waiting; apply copies under the group with a claude-<draft> name", async () => {
  const c = fake(swatchTables(), [mcpDraftImageObjectName("@swatch-M1", "image/webp", 5)]);
  await assert.rejects(previewMaterialSwatches(c as never, { draft_id: "D1" }, "U2"), /not yours/);
  const preview = await previewMaterialSwatches(c as never, { draft_id: "D1" }, "U1");
  assert.deepEqual(preview.swatches.map((item) => item.material), ["W01 · Oak"]);
  assert.deepEqual(preview.no_swatch_uploaded_yet, ["Walnut"]);
  await applyMaterialSwatches(c as never, { draft_id: "D1", preview_token: preview.preview_token!, confirmed: true }, "U1");
  assert.equal(c.uploads.length, 1);
  assert.match(c.uploads[0], /^brand-materials\/B1\/G1\/claude-D1-[0-9a-f]{12}\.webp$/);
  const call = c.calls[0] as { name: string; args: { p_draft_id: string; p_items: Array<{ material_id: string; image_url: string; expect_updated_at: string }> } };
  assert.equal(call.name, "mcp_set_material_swatches");
  assert.deepEqual(call.args.p_items.map((item) => [item.material_id, item.expect_updated_at]), [["M1", "2026-12-01T00:00:00Z"]]);
  assert.equal(call.args.p_items[0].image_url, `product-images:${c.uploads[0]}`);
});

test("finishing: product library roles; apply tools write", () => {
  const names = toolsForRole("admin_manager" as never).map((tool) => tool.name);
  for (const name of ["preview_template_lifecycle", "apply_template_lifecycle", "preview_material_swatches", "apply_material_swatches"]) assert.ok(names.includes(name), name);
  assert.equal(toolsForRole("admin_manager" as never).find((tool) => tool.name === "apply_template_lifecycle")?.writes, true);
  assert.ok(!toolsForRole("viewer" as never).some((tool) => tool.name === "apply_template_lifecycle"));
});

test("finishing SQL: never deletes a product, version checks, logs, undo, storage only under the draft's group, allowlist kept", () => {
  const sql = readFileSync("supabase/proposed/mcp_finishing.sql", "utf8");
  assert.doesNotMatch(sql, /delete from public\.product_templates/);
  assert.doesNotMatch(sql, /delete from public\.brand_materials/);
  assert.match(sql, /set is_active = \(st = 'active'\), lifecycle_status = st/);
  assert.match(sql, /'template_lifecycle', 'material_swatch_replace'/);
  assert.match(sql, /d\.payload->>'group_id' = \(storage\.foldername\(p_name\)\)\[3\]/);
  assert.match(sql, /'rpc\/mcp_add_supplier_coverage', 'rpc\/mcp_undo_supplier_coverage',\s+'rpc\/mcp_set_template_lifecycle'/);
});
