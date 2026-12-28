/* eslint-disable @typescript-eslint/no-explicit-any -- loose reads of tool results in tests */
import assert from "node:assert/strict";
import test from "node:test";
import { planProductChanges, resolveSubCategory, type ProductChangeContext } from "../products/template-product-changes.js";
import { mergeTemplateChangePatches, applyTemplateChangePatches } from "../products/template-change-patches.js";
import { editTemplateUpdateDraft, getTemplateUpdateKit } from "./template-update.js";

const categories = [
  { id: "storage", name: "Storage", parent_id: null, brand_id: "b1" },
  { id: "seating", name: "Seating", parent_id: null, brand_id: "b1" },
  { id: "cab", name: "Cabinets", parent_id: "storage", brand_id: "b1" },
  { id: "lock", name: "Lockers", parent_id: "storage", brand_id: "b1" },
  { id: "visit", name: "Visitor", parent_id: "seating", brand_id: "b1" },
  { id: "visit2", name: "Visitor", parent_id: "storage", brand_id: "b1" },
  { id: "other", name: "Cabinets", parent_id: "x", brand_id: "b2" },
];
const context = (over: Partial<ProductChangeContext> = {}): ProductChangeContext => ({
  brandId: "b1", mainCategoryId: "storage", subCategoryIds: ["cab"], slotFilled: [true, false, ...Array(18).fill(false)],
  categoryImages: { cab: "proposed_image_url_1" }, categories, uploadedPhotos: new Set(["@product-1", "@product-2"]), ...over,
});

test("sub category names resolve within the brand; a name used twice needs Main > Sub", () => {
  assert.deepEqual(resolveSubCategory("cabinets", context()), { id: "cab" });
  assert.match((resolveSubCategory("Visitor", context()) as { error: string }).error, /Main > Sub/);
  assert.deepEqual(resolveSubCategory("Seating > Visitor", context()), { id: "visit" });
  assert.match((resolveSubCategory("Sofas", context()) as { error: string }).error, /no sub category/);
});

test("sub categories, product photos and sub category photos plan with current and new values", () => {
  const { lines, refused, plan } = planProductChanges([
    { op: "set_sub_categories", names: ["Seating > Visitor", "Lockers"] },
    { op: "set_product_photo", slot: 2, photo: "@product-2" },
    { op: "set_sub_category_image", sub_category: "Lockers", photo: "@product-2" },
    { op: "set_sub_category_image", sub_category: "Seating > Visitor", photo: "image-1" },
  ], context());
  assert.deepEqual(refused, []);
  assert.deepEqual(plan.subCategoryIds, ["lock", "visit"], "the first sub under the main category becomes primary");
  assert.deepEqual(plan.photos, [{ slot: 2, photo: "@product-2" }]);
  assert.deepEqual(plan.subCategoryImages, { lock: 2, visit: 1 });
  assert.equal(lines.find((line) => line.key === "subs")?.current, "Storage > Cabinets");
  assert.equal(lines.find((line) => line.key === "photo:2")?.current, "(empty)");
});

test("product changes refuse what doesn't fit and never empty the sub categories", () => {
  const { refused, plan } = planProductChanges([
    { op: "set_sub_categories", names: ["Seating > Visitor"] },
    { op: "set_product_photo", slot: 3, photo: "@product-9" },
    { op: "set_sub_category_image", sub_category: "Cabinets", photo: "image-5" },
  ], context());
  assert.equal(plan.subCategoryIds, null);
  assert.equal(refused.length, 3);
  assert.match(refused[0], /under the product's main category/);
  assert.match(refused[1], /not uploaded/);
  assert.match(refused[2], /Image 5 has no photo/);
  assert.match(planProductChanges([{ op: "set_sub_categories", names: [] }], context()).refused[0], /at least one/);
});

test("row patches ignore product patches, and the same product field merges", () => {
  const merged = mergeTemplateChangePatches([{ op: "set_product_photo", slot: 1, photo: "@product-1" }], [{ op: "set_product_photo", slot: 1, photo: "@product-2" }, { op: "set_sub_categories", names: ["Cabinets"] }]);
  assert.deepEqual(merged.map((patch) => patch.op), ["set_product_photo", "set_sub_categories"]);
  assert.equal((merged[0] as { photo: string }).photo, "@product-2");
  assert.deepEqual(applyTemplateChangePatches({ pricing: {}, optionGroups: [] }, merged), { lines: [], refused: [] });
});

test("edit_template_update_draft checks product changes against the saved product and its uploaded photos", async () => {
  const draft = { id: "d1", kind: "template_update", status: "pending", title: "Changes", target_record_id: "t1", payload: { mode: "changes", patches: [] } as unknown };
  const template = { id: "t1", brand_id: "b1", main_category_id: "storage", sub_category_id: "cab", template_name: "Universal Cabinets", proposed_image_url_1: "a/b.webp", variant_pricing: [], desking_size_pricing: [], category_pricing: [], accessory_pricing: [], currency: "EUR" };
  const tables: Record<string, unknown[]> = { product_template_sub_categories: [{ sub_category_id: "lock", sort_order: 1 }], product_template_category_images: [], product_categories: categories.filter((category) => category.brand_id === "b1") };
  const rpc: Array<Record<string, unknown>> = [];
  const from = (table: string) => {
    const result = { data: tables[table] ?? [], error: null };
    const query: any = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: table === "mcp_drafts" ? draft : template, error: null }), then: (resolve: (value: unknown) => void) => resolve(result) };
    return query;
  };
  const photo = `r_${Buffer.from("@product-1").toString("base64url")}.1700000000000.webp`;
  const client = { from, rpc: async (_name: string, args: Record<string, unknown>) => { rpc.push(args); draft.payload = args.p_payload; return { data: "d1", error: null }; }, storage: { from: () => ({ list: async () => ({ data: [{ name: photo }], error: null }) }) } } as never;
  const kit = await getTemplateUpdateKit(client, { template_id: "t1", rows_only: true }) as Record<string, any>;
  assert.deepEqual(kit.product.sub_categories, ["Storage > Cabinets", "Storage > Lockers"]);
  assert.deepEqual(kit.product.photos_filled, ["image-1"]);
  const ok = await editTemplateUpdateDraft(client, { draft_id: "d1", patches: [{ op: "set_product_photo", slot: 1, photo: "@product-1" }, { op: "set_sub_categories", names: ["Cabinets"] }] }, "user-1") as Record<string, any>;
  assert.equal(ok.saved, true);
  assert.equal(ok.changes_total, 2);
  const bad = await editTemplateUpdateDraft(client, { draft_id: "d1", patches: [{ op: "set_product_photo", slot: 2, photo: "@product-3" }] }, "user-1") as Record<string, any>;
  assert.equal(bad.saved, false);
  assert.equal(rpc.length, 1);
});
