/* eslint-disable @typescript-eslint/no-explicit-any -- loose reads of tool results in tests */
import assert from "node:assert/strict";
import test from "node:test";
import { editProductDraft, getProductDraftView, previewProductDraft } from "./product-draft-tools.js";
import { cropRectangle } from "./draft-images.js";
import { enosiLikeJson } from "../products/testing/enosi-like-draft.js";

/** Just enough of the Supabase client for these tools: one draft row, its image folder and mcp_save_draft. */
function fakeClient(payload: unknown, files: string[] = []) {
  const saved: Array<Record<string, unknown>> = [];
  const row = { id: "11111111-1111-4111-8111-111111111111", kind: "product_template", title: "Desk family", status: "pending", brand_id: null, focus: "desks", payload, check_report: { warnings: [], warnings_total: 0 } };
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: row, error: null }) };
  const client = {
    from: () => query,
    storage: { from: () => ({ list: async () => ({ data: files.map((name) => ({ name })), error: null }) }) },
    rpc: async (_name: string, params: Record<string, unknown>) => { saved.push(params); return { data: row.id, error: null }; },
  };
  return { client: client as never, saved, row };
}
const image = (rowId: string) => `r_${Buffer.from(rowId).toString("base64url")}.1700000000000.webp`;

test("get_product_draft summary is an outline, far smaller than the JSON", async () => {
  const json = JSON.parse(enosiLikeJson());
  const { client } = fakeClient(json, [image("desk-313"), image("@product-1"), image("@page-3")]);
  const view = await getProductDraftView(client, { draft_id: "11111111-1111-4111-8111-111111111111" }, "user") as Record<string, any>;
  assert.deepEqual(view.outline.price_matrices.map((matrix: { id: string; rows: number }) => [matrix.id, matrix.rows]), [["foil", 2], ["glass", 2]]);
  assert.deepEqual(view.images, { rows: 1, product: ["@product-1"], pages: ["@page-3"] });
  assert.ok(JSON.stringify(view).length < JSON.stringify(json).length);
  const one = await getProductDraftView(client, { draft_id: "11111111-1111-4111-8111-111111111111", ids: ["desk-405", "cable"] }, "user") as Record<string, any>;
  assert.deepEqual(one.objects.map((item: { id: string; where: string }) => [item.id, item.where]), [["desk-405", "priceMatrices / glass"], ["cable", "optionGroups"]]);
});

test("preview_product_draft gives price per finish, required picks and total per model", async () => {
  const { client } = fakeClient(JSON.parse(enosiLikeJson()), [image("desk-313")]);
  const preview = await previewProductDraft(client, { draft_id: "11111111-1111-4111-8111-111111111111", model_ids: ["desk-313"] }, "user") as Record<string, any>;
  assert.equal(preview.ok, true);
  assert.equal(preview.models.length, 1);
  const [model] = preview.models;
  assert.deepEqual(model.price, { "Painted Legs": 1148, "Chromed Legs": 1340 });
  assert.deepEqual(model.total_with_required, { "Painted Legs": 1148 + 1063, "Chromed Legs": 1340 + 1063 });
  assert.deepEqual(model.required, ["service-units: 223 x1"]);
  assert.equal(model.image, true);
});

test("edit_product_draft patches by id, keeps the draft id and returns only the changes", async () => {
  const { client, saved, row } = fakeClient(JSON.parse(enosiLikeJson()));
  const result = await editProductDraft(client, { draft_id: row.id, patches: [
    { op: "rename_group", group_id: "cable", name: "Cable Trays" },
    { op: "set_price", row_id: "desk-303", column_id: "chromed-legs", price: 1450 },
    { op: "set_applicability", group_id: "cable", rules: [{ target: { kind: "price_matrix", group_id: "foil", row_id: "desk-303" }, required: false, visible: true }] },
    { op: "set_price", row_id: "desk-303", price: 1 },
  ] }) as Record<string, any>;
  assert.equal(result.saved, true);
  assert.deepEqual(result.changed, ["cable: name \"Cable Management\" -> \"Cable Trays\"", "desk-303 [chromed-legs]: 1419 -> 1450", "cable: applicability 0 -> 1 rules"]);
  assert.equal(result.refused.length, 1, "a price without its column is refused, not guessed");
  assert.equal(saved[0].p_draft_id, row.id);
  const payload = saved[0].p_payload as any;
  assert.equal(payload.pricing.priceMatrices[0].rows[0].prices["chromed-legs"], 1450);
  assert.equal(saved[0].p_focus, "desks");
});

test("edit_product_draft saves nothing when the change would block Apply", async () => {
  const { client, saved, row } = fakeClient(JSON.parse(enosiLikeJson()));
  const result = await editProductDraft(client, { draft_id: row.id, patches: [
    { op: "set_applicability", group_id: "cable", rules: [{ target: { kind: "price_matrix", group_id: "foil", row_id: "desk-999" }, required: false, visible: true }] },
  ] }) as Record<string, any>;
  assert.equal(result.saved, false);
  assert.equal(saved.length, 0);
});

test("crop boxes are clamped to the page and tiny boxes are refused", () => {
  assert.deepEqual(cropRectangle(2000, 1000, { x: 0.1, y: 0.2, width: 0.25, height: 0.3 }), { left: 200, top: 200, width: 500, height: 300 });
  assert.deepEqual(cropRectangle(2000, 1000, { x: 0.9, y: 0.9, width: 0.5, height: 0.5 }), { left: 1800, top: 900, width: 200, height: 100 });
  assert.equal(cropRectangle(2000, 1000, { x: 0.5, y: 0.5, width: 0.001, height: 0.001 }), null);
});

test("crop_draft_images crops row photos on the server from an uploaded page", async () => {
  const sharp = (await import("sharp")).default;
  const page = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: { r: 255, g: 255, b: 255 } } }).webp().toBuffer();
  const uploads: Array<{ path: string; bytes: number }> = [];
  const row = { id: "11111111-1111-4111-8111-111111111111", kind: "product_template", status: "pending", created_by: "user", payload: JSON.parse(enosiLikeJson()) };
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: row, error: null }) };
  const client = {
    from: () => query,
    storage: { from: () => ({
      list: async () => ({ data: [{ name: image("@page-3") }], error: null }),
      download: async () => ({ data: new Blob([page]), error: null }),
      upload: async (path: string, bytes: Uint8Array) => { uploads.push({ path, bytes: bytes.length }); return { error: null }; },
    }) },
  } as never;
  const { cropDraftImages } = await import("./draft-images.js");
  const result = await cropDraftImages(client, { draft_id: row.id, crops: [
    { row_id: "desk-303", page: 3, box: { x: 0.1, y: 0.1, width: 0.2, height: 0.3 } },
    { row_id: "desk-313", page: 4, box: { x: 0.1, y: 0.1, width: 0.2, height: 0.3 } },
  ] }, "user") as Record<string, any>;
  assert.equal(result.cropped, 1);
  assert.deepEqual(result.missing_pages, ["@page-4"]);
  assert.equal(uploads.length, 1);
  assert.match(uploads[0].path, new RegExp(`^user/${row.id}/r_${Buffer.from("desk-303").toString("base64url")}\\.\\d+\\.webp$`));
  const unknown = await cropDraftImages(client, { draft_id: row.id, crops: [{ row_id: "nope", page: 3, box: { x: 0, y: 0, width: 0.5, height: 0.5 } }] }, "user") as Record<string, any>;
  assert.equal(unknown.ok, false);
});

test("only price list page pictures are picked for cleanup", async () => {
  const { mcpDraftPagePictureNames } = await import("../products/mcp-draft-page-cleanup.js");
  const { isMcpDraftPageImage } = await import("../products/mcp-draft-images.js");
  assert.deepEqual(mcpDraftPagePictureNames([image("@page-1"), image("@page-12"), image("desk-303"), image("@product-1"), image("@pages")]), [image("@page-1"), image("@page-12")]);
  assert.equal(isMcpDraftPageImage("@page-200"), true);
  assert.equal(isMcpDraftPageImage("@page-0"), false);
  assert.equal(isMcpDraftPageImage("@page-2001"), false);
});
