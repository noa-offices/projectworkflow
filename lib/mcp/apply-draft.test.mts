import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { headlessSmartSetupSave, headlessUnchangedSave, savedTemplateSmartWorkspace, type SavedTemplatePricingColumns } from "../products/headless-template-pricing.js";
import { createReviewedProductTemplateDraft, reviewedProductTemplateDraftForApply } from "../products/smart-product-review.js";
import { canonicalSubgroupsForSmartSetupApply } from "../products/smart-product-row-images.js";
import { applyTemplateChangePatches, type TemplateChangePatch } from "../products/template-change-patches.js";
import type { ProductTemplateDraft } from "../products/product-template-draft.js";
import { pricingChanges } from "./apply-draft.js";

// Shapes as saved by the app (taken from saved products, names changed).
const meetingTable: SavedTemplatePricingColumns = {
  desking_size_pricing: [],
  category_pricing: [],
  variant_pricing: [
    { id: "panel", pricing_type: "base_model_group", group_name: "Panel Base", is_active: true, sort_order: 0, subgroups: [{ id: "auto-panel", row_ids: ["m1", "m2"], is_active: true, sort_order: 0, subgroup_name: "Panel" }], items: [
      { id: "m1", price: 242, currency: "EUR", dimension: "W:2100 D:1000 H:736 mm", is_active: true, sort_order: 0, display_name: "Table W210", variant_name: "Table W210", specification: "Meeting table.", supplier_price_list_code: "111 566" },
      { id: "m2", price: 282, currency: "EUR", dimension: "W:2600 D:1000 H:736 mm", is_active: true, sort_order: 1, display_name: "Table W260", variant_name: "Table W260", specification: "Meeting table.", supplier_price_list_code: "111 567" },
    ] },
    { id: "round", pricing_type: "base_model_group", group_name: "Round", is_active: true, sort_order: 1, items: [
      { id: "r1", price: 83, currency: "EUR", dimension: "Ø800 H:736 mm", is_active: true, sort_order: 0, display_name: "Round 80", variant_name: "Round 80", specification: "Round table.", importantRequirements: ["Metal base required"], supplier_price_list_code: "111 561" },
    ] },
  ],
  accessory_pricing: [
    { id: "roundBase", group_name: "Base for Round Table", is_active: true, sort_order: 0, group_is_required: true, items: [{ id: "b1", price: 344, currency: "EUR", dimension: "Ø590", is_active: true, item_name: "Round metal base", sort_order: 0, specification: "Metal base.", supplier_price_list_code: "111 564" }],
      conditional_configuration: { role: "companion", selection: "exactly_one", applicability: [{ target: { kind: "base_model", row_id: "r1", group_id: "round" }, visible: true, required: true, fixed_quantity: 1 }] } },
  ],
};

const desk: SavedTemplatePricingColumns = {
  desking_size_pricing: [],
  variant_pricing: [],
  category_pricing: [{ id: "desk", group_name: "L-Shape Desk", is_active: true, sort_order: 0, category_label: "Desk Size", price_categories: ["2000", "2200"],
    price_columns: [{ id: "2000", label: "2000 x 2000 mm", dimension_code: "2000_x_2000_mm" }, { id: "2200", label: "2200 x 2000 mm", dimension_code: "2200_x_2000_mm" }],
    items: [{ id: "desk-row", prices: { 2000: 1045, 2200: 1161 }, currency: "USD", dimension: "D:2000 H:750 mm", is_active: true, sort_order: 0, display_name: "L-Shape Desk", pricing_type: null, variant_name: "L-Shape Desk", specification: "Executive desk.", pricing_category_id: null, pricing_category_name: null, unavailable_categories: [], supplier_price_list_code: "No.8", modular_default_dimension: null, modular_default_specification: null }] }],
  accessory_pricing: [{ id: "modesty", group_name: "Extra Modesty Panel", is_active: true, sort_order: 0, group_is_required: false, price_categories: [{ id: "2000", label: "2000 x 2000 mm" }, { id: "2200", label: "2200 x 2000 mm" }],
    items: [{ id: "modesty-item", price: null, prices: { 2000: 55, 2200: 65 }, currency: "USD", dimension: "", is_active: true, item_name: "Modesty Panel", sort_order: 0, specification: "Extra panel.", supplier_price_list_code: "" }],
    conditional_configuration: { role: "accessory", selection: "unrestricted", applicability: [{ target: { kind: "price_matrix", row_id: "desk-row", group_id: "desk" }, visible: true, required: false, allowed_item_ids: ["modesty-item"] }] } }],
};

const tables: SavedTemplatePricingColumns = {
  desking_size_pricing: [], variant_pricing: [], accessory_pricing: [],
  category_pricing: [{ id: "sizes", group_name: "Size", is_active: true, sort_order: 0, pricing_type: "modular_group", price_categories: [], modular_pricing_mode: "direct", items: [
    { id: "large", price: 98, prices: {}, currency: "USD", dimension: "Ø800", is_active: true, sort_order: 0, display_name: "Large", pricing_type: "modular_item", variant_name: "Large", specification: "Coffee table.", unavailable_categories: [], supplier_price_list_code: "No.6" },
    { id: "small", price: 72, prices: {}, currency: "USD", dimension: "Ø500", is_active: true, sort_order: 1, display_name: "Small", pricing_type: "modular_item", variant_name: "Small", specification: "Side table.", unavailable_categories: [], supplier_price_list_code: "" },
  ] }],
};

/** Edit in Smart Setup on the saved product, the given changes, Save Changes: as ClaudeTemplateChangesPanel and the form do. */
function saveChanges(saved: SavedTemplatePricingColumns, patches: TemplateChangePatch[]) {
  const texts = { template_name: "Test", currency: "USD" };
  const workspace = savedTemplateSmartWorkspace(saved, texts);
  const body = structuredClone(createReviewedProductTemplateDraft(workspace.draft)) as unknown as Record<string, unknown>;
  const applied = applyTemplateChangePatches(body, patches);
  const next = body as unknown as ProductTemplateDraft;
  return { applied, result: headlessSmartSetupSave(saved, { draft: reviewedProductTemplateDraftForApply(next), plan: workspace.plan, subgroupAssignments: canonicalSubgroupsForSmartSetupApply(next, workspace.plan, workspace.subgroups ?? {}), snapshotTexts: texts }) };
}

for (const [name, saved] of Object.entries({ meetingTable, desk, tables })) {
  test(`${name}: saving with nothing changed writes the saved JSON back as it was`, () => {
    assert.deepEqual(headlessUnchangedSave(saved), saved);
    const { result } = saveChanges(saved, []);
    assert.deepEqual(result.changedSections, []);
    assert.deepEqual(result.columns, saved);
  });
}

test("a price change on a Base / Model row changes only that price", () => {
  const { result } = saveChanges(meetingTable, [{ op: "set_price", row_id: "m1", price: 250 }]);
  assert.deepEqual(result.changedSections, ["baseModel"]);
  const changes = pricingChanges(meetingTable, result.columns);
  assert.deepEqual(changes.prices.map((line) => [line.item, line.old_price, line.new_price]), [["Table W210", 242, 250]]);
  assert.deepEqual([changes.added, changes.switched, changes.edited, changes.removed, changes.groupChanges], [[], [], [], [], []]);
  // Subgroups, rules and the other sections stay exactly as saved.
  assert.deepEqual(result.columns.accessory_pricing, meetingTable.accessory_pricing);
  assert.deepEqual((result.columns.variant_pricing as Array<{ subgroups?: unknown }>)[0].subgroups, (meetingTable.variant_pricing as Array<{ subgroups?: unknown }>)[0].subgroups);
});

test("a Matrix price by column and a Modular price change only that cell", () => {
  const matrix = saveChanges(desk, [{ op: "set_price", row_id: "desk-row", column_id: "2200", price: 1200 }]).result;
  assert.deepEqual(pricingChanges(desk, matrix.columns).prices.map((line) => [line.column, line.old_price, line.new_price]), [["2200", 1161, 1200]]);
  assert.deepEqual(matrix.columns.accessory_pricing, desk.accessory_pricing);
  const modular = saveChanges(tables, [{ op: "set_price", row_id: "small", price: 75 }]).result;
  assert.deepEqual(modular.changedSections, ["modular"]);
  assert.deepEqual(pricingChanges(tables, modular.columns).prices.map((line) => [line.item, line.old_price, line.new_price]), [["Small", 72, 75]]);
});

test("switching a row off keeps it, inactive; supplier code and parts survive the save", () => {
  const { result } = saveChanges(meetingTable, [
    { op: "set_row_active", row_id: "m2", active: false },
    { op: "set_supplier_code", row_id: "m1", code: "111 566-X" },
    { op: "set_price_components", row_id: "r1", parts: [{ code: "111 561", quantity: 1 }, { code: "111 564", quantity: 1 }] },
  ]);
  const changes = pricingChanges(meetingTable, result.columns);
  assert.deepEqual(changes.switched.map((line) => [line.item, line.on]), [["Table W260", false]]);
  assert.deepEqual(changes.removed, []);
  const rows = (result.columns.variant_pricing as Array<{ items: Array<Record<string, unknown>> }>).flatMap((group) => group.items);
  assert.equal(rows.find((row) => row.id === "m1")?.supplier_price_list_code, "111 566-X");
  assert.deepEqual(rows.find((row) => row.id === "r1")?.price_components, [{ code: "111 561", quantity: 1 }, { code: "111 564", quantity: 1 }]);
});

test("a row that would disappear is reported, never saved silently", () => {
  const without = structuredClone(meetingTable);
  (without.variant_pricing as Array<{ items: unknown[] }>)[0].items.pop();
  assert.deepEqual(pricingChanges(meetingTable, without).removed, ["Base / Model: Table W260 (m2)"]);
});

test("the SQL: product library roles, version check, copy of what it replaces, never deletes a product, add-only pictures, connector allowlist", () => {
  const sql = readFileSync("supabase/proposed/mcp_apply_template_draft.sql", "utf8");
  assert.match(sql, /mcp_apply_template_draft\(p_draft_id uuid, p_template_id uuid, p_expect_updated_at timestamptz, p_cols jsonb, p_side jsonb\)\nreturns jsonb language plpgsql security definer set search_path = ''/);
  assert.match(sql, /if not public\.mcp_can_link_products\(\) then/);
  assert.match(sql, /cur\.updated_at is distinct from p_expect_updated_at/);
  assert.match(sql, /d\.created_by <> auth\.uid\(\)/);
  assert.match(sql, /'template_draft_apply'/);
  assert.match(sql, /update public\.product_templates set is_active = false, lifecycle_status = 'archived'/);
  assert.doesNotMatch(sql, /delete from public\.product_templates/);
  assert.match(sql, /'rpc\/mcp_apply_template_draft', 'rpc\/mcp_undo_template_draft'/);
  assert.match(sql, /\(bucket_id = 'product-images'::text\) AND public\.mcp_can_add_product_picture\(name\)/);
  assert.match(sql, /d\.created_by = auth\.uid\(\) and d\.status = 'pending'/);
  assert.match(sql, /revoke all on function public\.mcp_write_template_columns\(uuid, jsonb\) from public, anon, authenticated;/);
});

test("a new product draft saves as Apply + Add template would, and reopening it changes nothing", async () => {
  const { enosiLikeJson } = await import("../products/testing/enosi-like-draft.js");
  const { parseSmartProductJsonImport } = await import("../products/smart-product-json-import.js");
  const { smartSetupDraftApplyCheck, initialSmartSetupReviewSubgroups } = await import("../products/smart-setup-apply-gate.js");
  const parsed = parseSmartProductJsonImport(enosiLikeJson());
  assert.equal(parsed.kind, "valid");
  const check = smartSetupDraftApplyCheck((parsed as { validation: { draft: ProductTemplateDraft } }).validation.draft);
  assert.deepEqual(check.issues, []);
  const saved = headlessSmartSetupSave(null, { draft: reviewedProductTemplateDraftForApply(check.draft), plan: check.plan, subgroupAssignments: canonicalSubgroupsForSmartSetupApply(check.draft, check.plan, initialSmartSetupReviewSubgroups(check.draft, "import")) });
  const added = pricingChanges(null, saved.columns).added;
  assert.ok(added.length > 0);
  // Every row the Apply dry run maps reaches the saved columns.
  const mappedIds = [...(check.mapped?.baseModel.rows ?? []), ...(check.mapped?.baseModel.groups ?? []).flatMap((group) => group.items), ...(check.mapped?.categoryResult.groups ?? []).flatMap((group) => group.items ?? []), ...(check.mapped?.accessoryResult.groups ?? []).flatMap((group) => group.items ?? [])].map((row) => (row as { id?: string }).id);
  for (const rowId of mappedIds) assert.ok(added.some((line) => line.id === rowId), String(rowId));
  assert.deepEqual(headlessUnchangedSave(saved.columns), saved.columns);
  assert.deepEqual(saveChanges(saved.columns, []).result.columns, saved.columns);
});

test("Add More JSON: the same JSON again adds nothing; a new option group is added and every saved row and price stays", async () => {
  const { enosiLikeJson } = await import("../products/testing/enosi-like-draft.js");
  const { parseSmartProductJsonImport } = await import("../products/smart-product-json-import.js");
  const { smartSetupDraftApplyCheck, initialSmartSetupReviewSubgroups } = await import("../products/smart-setup-apply-gate.js");
  const { applyTemplateAdditions, additionSummary, parseAdditionJson } = await import("../products/template-additions.js");
  const parsed = parseSmartProductJsonImport(enosiLikeJson()) as { validation: { draft: ProductTemplateDraft } };
  const check = smartSetupDraftApplyCheck(parsed.validation.draft);
  const saved = headlessSmartSetupSave(null, { draft: reviewedProductTemplateDraftForApply(check.draft), plan: check.plan, subgroupAssignments: canonicalSubgroupsForSmartSetupApply(check.draft, check.plan, initialSmartSetupReviewSubgroups(check.draft, "import")) }).columns;
  const texts = { template_name: "Test", currency: "EUR" };
  const workspace = savedTemplateSmartWorkspace(saved, texts);
  const current = createReviewedProductTemplateDraft(workspace.draft);
  const save = (draft: ProductTemplateDraft, plan: typeof workspace.plan) => headlessSmartSetupSave(saved, { draft: reviewedProductTemplateDraftForApply(draft), plan, subgroupAssignments: canonicalSubgroupsForSmartSetupApply(draft, plan, workspace.subgroups ?? {}), snapshotTexts: texts }).columns;

  // The same JSON again: the dialog's recommendations add nothing new.
  const same = applyTemplateAdditions(current, workspace.plan, [{ json: JSON.parse(enosiLikeJson()) }]);
  assert.deepEqual(same.problems, []);
  const sameChanges = pricingChanges(saved, save(same.draft, same.plan));
  assert.deepEqual([sameChanges.added.length, sameChanges.prices.length, sameChanges.removed.length], [0, 0, 0]);

  // A JSON with one new accessory group.
  const json = JSON.parse(enosiLikeJson()) as { optionGroups: Array<Record<string, unknown>>; pricing: Record<string, unknown[]> };
  const extra = { id: "cable-tray", label: "Cable Tray", selection: { mode: "choose_multiple", minSelections: 0, maxSelections: null, defaultItemIds: [] },
    items: [{ id: "tray-1", label: "Cable Tray W1200", displayName: "Cable Tray W1200", price: 45, currency: "EUR", dimensions: null, specification: "Steel cable tray.", supplierCodes: ["CT120"], sourceRefs: [] }] };
  const onlyNew = { ...json, optionGroups: [extra], pricing: { workstationRows: [], baseModelRows: [], modularGroups: [], priceMatrices: [] } };
  const incoming = parseAdditionJson(onlyNew);
  assert.ok(!("errors" in incoming), JSON.stringify("errors" in incoming ? incoming.errors : []));
  const summary = additionSummary(current, workspace.plan, (incoming as { draft: ProductTemplateDraft }).draft);
  assert.deepEqual(summary.groups.map((group) => [group.group, group.action]), [["Cable Tray", "add"]]);
  const added = applyTemplateAdditions(current, workspace.plan, [{ json: onlyNew }]);
  assert.deepEqual(added.problems, []);
  const changes = pricingChanges(saved, save(added.draft, added.plan));
  assert.deepEqual(changes.added.map((line) => line.id), ["tray-1"]);
  assert.deepEqual([changes.prices.length, changes.removed.length, changes.switched.length], [0, 0, 0]);

  // A merge into a group it is not compatible with is refused before anything is saved.
  const bad = applyTemplateAdditions(current, workspace.plan, [{ json: onlyNew, groups: [{ route_key: summary.groups[0].route_key, action: "merge", target_key: "matrix:foil" }] }]);
  assert.ok(bad.problems.some((problem) => /target_key/.test(problem)));
});

test("Add More JSON: the app never opens a changes draft with added JSON, and the edit tool keeps the added JSON", () => {
  const page = readFileSync("app/products/templates/page.tsx", "utf8");
  assert.match(page, /if \(changes\?\.additions\?\.length\) return null;/);
  const update = readFileSync("lib/mcp/template-update.ts", "utf8");
  assert.match(update, /patches: merged, \.\.\.\(current\.additions\?\.length \? \{ additions: current\.additions \} : \{\}\)/);
});
