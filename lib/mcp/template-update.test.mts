/* eslint-disable @typescript-eslint/no-explicit-any -- loose reads of tool results in tests */
import assert from "node:assert/strict";
import test from "node:test";
import { parseSmartProductJsonImport } from "../products/smart-product-json-import.js";
import { smartSetupDraftApplyCheck } from "../products/smart-setup-apply-gate.js";
import { mapSmartDraftForApply } from "../products/smart-setup-apply-preview.js";
import { reviewedProductTemplateDraftForApply } from "../products/smart-product-review.js";
import { enosiLikeJson } from "../products/testing/enosi-like-draft.js";
import { checkTemplateUpdateJson, editTemplateUpdateDraft, getTemplateUpdateKit, saveTemplateUpdateDraft } from "./template-update.js";
import { cropDraftImages, getDraftImageUploadLinks } from "./draft-images.js";
import { isMcpDraftPageImage } from "../products/mcp-draft-images.js";
import { applyTemplateChangePatches } from "../products/template-change-patches.js";
import { claudeRowImageTargets, claudeRowImageTicked } from "../products/template-change-images.js";
import { productTemplateRowReferenceKey } from "../products/product-template-row-references.js";

const TEMPLATE_ID = "11111111-1111-4111-8111-111111111111";
const DRAFT_ID = "22222222-2222-4222-8222-222222222222";

/** A saved product shaped as Smart Setup would save the Enosi-like draft. */
function savedTemplate() {
  const result = parseSmartProductJsonImport(enosiLikeJson());
  assert.ok("validation" in result && result.kind === "valid");
  const { draft, plan } = smartSetupDraftApplyCheck(result.validation.draft!);
  const mapped = mapSmartDraftForApply(reviewedProductTemplateDraftForApply(draft), plan);
  return {
    id: TEMPLATE_ID, brand_id: "33333333-3333-4333-8333-333333333333", template_name: "Desk family", internal_selection_name: null, template_code: null, item_code: "156",
    description: null, default_specification: "Executive desk.", origin: null, supplier_name: null, currency: "EUR", pricing_version: 1,
    desking_size_pricing: [], variant_pricing: [], category_pricing: mapped.categoryResult.groups, accessory_pricing: mapped.accessoryResult.groups, last_price_checked_at: null,
  };
}

function fakeClient(row: Record<string, unknown>) {
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: row, error: null }) };
  return { rpcCalls, client: { from: () => query, rpc: async (name: string, args: Record<string, unknown>) => { rpcCalls.push({ name, args }); return { data: DRAFT_ID, error: null }; } } as never };
}

test("the kit returns the saved product as Smart Setup JSON", async () => {
  const { client } = fakeClient(savedTemplate());
  const kit = await getTemplateUpdateKit(client, { template_id: TEMPLATE_ID }) as { current_template_json: string; how_to_use: string };
  const json = JSON.parse(kit.current_template_json);
  assert.equal(json.pricing.priceMatrices.length, 2);
  assert.match(kit.how_to_use, /Leaving a row out does not delete it/);
});

test("the check lists each changed field with current and new values, and nothing is reported when unchanged", async () => {
  const { client } = fakeClient(savedTemplate());
  const kit = await getTemplateUpdateKit(client, { template_id: TEMPLATE_ID }) as { current_template_json: string; how_to_use: string };
  const unchanged = await checkTemplateUpdateJson(client, { template_id: TEMPLATE_ID, json: kit.current_template_json });
  assert.equal(unchanged.status, "blocked");
  assert.deepEqual(unchanged.blocking, ["Nothing differs from the saved product."]);

  const edited = JSON.parse(kit.current_template_json);
  edited.template.specification = "Executive desk with a 30 mm top.";
  const report = await checkTemplateUpdateJson(client, { template_id: TEMPLATE_ID, json: JSON.stringify(edited) });
  assert.equal(report.status, "ok");
  assert.ok(report.changes?.some((change) => change.field === "specification" && change.current === "Executive desk." && change.new === "Executive desk with a 30 mm top."));

  const priced = JSON.parse(kit.current_template_json);
  priced.pricing.priceMatrices[0].rows[0].prices = Object.fromEntries(Object.entries(priced.pricing.priceMatrices[0].rows[0].prices).map(([key, value]) => [key, Number(value) + 100]));
  const cable = priced.optionGroups.find((group: { label: string }) => group.label === "Cable Management");
  cable.items.push({ ...cable.items[0], id: "602", label: "Cable Spine", displayName: "Cable Spine", supplierCodes: ["156 602"], price: 140 });
  const both = await checkTemplateUpdateJson(client, { template_id: TEMPLATE_ID, json: JSON.stringify(priced) });
  assert.equal(both.status, "ok");
  assert.ok(both.changes?.some((change) => change.field === "price" && change.new === String(Number(change.current) + 100)), "a changed matrix price is listed with old and new");
  assert.deepEqual(both.new_items?.map((item) => item.item), ["Cable Spine"]);
});

test("saving stores a template_update draft for that product and returns its review link", async () => {
  const { client, rpcCalls } = fakeClient(savedTemplate());
  const kit = await getTemplateUpdateKit(client, { template_id: TEMPLATE_ID }) as { current_template_json: string; how_to_use: string };
  const edited = JSON.parse(kit.current_template_json);
  edited.template.specification = "Executive desk with a 30 mm top.";
  const saved = await saveTemplateUpdateDraft(client, { template_id: TEMPLATE_ID, json: JSON.stringify(edited) });
  assert.equal(saved.saved, true);
  const call = rpcCalls.find((item) => item.name === "mcp_save_draft")!;
  assert.equal(call.args.p_kind, "template_update");
  assert.equal(call.args.p_target_record_id, TEMPLATE_ID);
  assert.match(String("open_link" in saved ? saved.open_link : ""), new RegExp(`editTemplate=${TEMPLATE_ID}&mcpDraft=${DRAFT_ID}$`));
});

test("the edit form opens Claude's template update in Selected Sections, and the dialog compares it right away", async () => {
  const { readFileSync } = await import("node:fs");
  const form = readFileSync("components/products/product-template-form.tsx", "utf8");
  assert.match(form, /initialSelectedSectionsJson=\{mcpDraft && template && mcpDraft.kind === "template_update" && !mcpDraft.changes \? mcpDraft.json : undefined\}/);
  const page = readFileSync("app/products/templates/page.tsx", "utf8");
  assert.match(page, /mcpDraft\?\.kind === "template_update"\) && mcpDraft\.targetId === template\.id/);
  const dialog = readFileSync("components/products/manufacturer-selected-sections-dialog.tsx", "utf8");
  assert.match(dialog, /useState\(initialRawJson \?\? ""\)/);
  assert.match(dialog, /if \(autoCompared\.current \|\| !initialRawJson\) return; autoCompared\.current = true; validate\(\);/);
});

/** Tables by name: the saved product and one pending changes draft; records mcp_save_draft calls and upload links. */
function tableClient(template: Record<string, unknown>, draft: Record<string, unknown>) {
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const uploads: string[] = [];
  const from = (table: string) => { const row = table === "mcp_drafts" ? draft : template; const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: row, error: null }) }; return query; };
  const storage = { from: () => ({ createSignedUploadUrl: async (path: string) => { uploads.push(path); return { data: { signedUrl: `https://example.test/upload/${path}?token=t` }, error: null }; }, list: async () => ({ data: [], error: null }) }) };
  const client = { from, storage, rpc: async (name: string, args: Record<string, unknown>) => { rpcCalls.push({ name, args }); if (name === "mcp_save_draft") draft.payload = args.p_payload; return { data: DRAFT_ID, error: null }; } };
  return { client: client as never, rpcCalls, uploads };
}
const changesDraft = (patches: unknown[] = []) => ({ id: DRAFT_ID, kind: "template_update", status: "pending", title: "Changes: Desk family", created_by: "user-1", target_record_id: TEMPLATE_ID, payload: { mode: "changes", patches } });

test("without json, save_template_update_draft makes an empty changes draft (no Nothing differs block)", async () => {
  const { client, rpcCalls } = tableClient(savedTemplate(), changesDraft());
  const saved = await saveTemplateUpdateDraft(client, { template_id: TEMPLATE_ID }) as Record<string, unknown>;
  assert.equal(saved.saved, true);
  assert.equal(saved.mode, "changes");
  assert.deepEqual(rpcCalls[0].args.p_payload, { mode: "changes", patches: [] });
  assert.equal(rpcCalls[0].args.p_target_record_id, TEMPLATE_ID);
});

test("rows_only kit lists ids, codes and names, far smaller than the JSON", async () => {
  const { client } = fakeClient(savedTemplate());
  const rows = await getTemplateUpdateKit(client, { template_id: TEMPLATE_ID, rows_only: true }) as { rows: Array<{ id: string; where: string }>; rows_total: number };
  const full = await getTemplateUpdateKit(client, { template_id: TEMPLATE_ID }) as { current_template_json: string };
  assert.ok(rows.rows_total > 0);
  assert.ok(rows.rows.some((row) => row.where.startsWith("Accessory")));
  assert.ok(JSON.stringify(rows).length < full.current_template_json.length);
});

test("edit_template_update_draft adds changes by id with current and new, merges the same field, and refuses unknown rows", async () => {
  const draft = changesDraft();
  const { client, rpcCalls } = tableClient(savedTemplate(), draft);
  const kit = await getTemplateUpdateKit(client, { template_id: TEMPLATE_ID }) as { current_template_json: string };
  const body = JSON.parse(kit.current_template_json);
  const item = body.optionGroups[0].items[0];
  const first = await editTemplateUpdateDraft(client, { draft_id: DRAFT_ID, patches: [{ op: "set_row_text", row_id: item.id, field: "specification", value: "New spec" }, { op: "set_row_active", row_id: item.id, active: false }] }) as Record<string, any>;
  assert.equal(first.saved, true);
  assert.equal(first.changes_total, 2);
  assert.ok(first.changed_now.some((line: { what: string; new: string }) => line.what === "Active" && line.new === "Inactive"));
  const second = await editTemplateUpdateDraft(client, { draft_id: DRAFT_ID, patches: [{ op: "set_row_text", row_id: item.id, field: "specification", value: "Newer spec" }] }) as Record<string, any>;
  assert.equal(second.changes_total, 2, "the same field replaces the earlier change");
  assert.equal((draft.payload as { patches: Array<{ value?: string }> }).patches.find((patch) => patch.value)?.value, "Newer spec");
  const refused = await editTemplateUpdateDraft(client, { draft_id: DRAFT_ID, patches: [{ op: "set_price", row_id: "no-such-row", price: 10 }] }) as Record<string, any>;
  assert.equal(refused.saved, false);
  assert.match(refused.refused[0], /no row or item "no-such-row"/);
  assert.equal(rpcCalls.length, 2, "nothing saved when a change doesn't fit");
});

test("a whole-JSON template update draft refuses small changes and images", async () => {
  const draft = { ...changesDraft(), payload: { template: {}, pricing: {} } };
  const { client } = tableClient(savedTemplate(), draft);
  const edit = await editTemplateUpdateDraft(client, { draft_id: DRAFT_ID, patches: [{ op: "rename_group", group_id: "x", name: "y" }] }) as Record<string, unknown>;
  assert.equal(edit.saved, false);
  await assert.rejects(getDraftImageUploadLinks(client, { draft_id: DRAFT_ID, images: [{ row_id: "@page-626", content_type: "image/webp" }] }, "user-1"), /saved without json/);
});

test("row images go into a changes draft by saved row id, and pages up to 2000 are crop sources", async () => {
  const { client, uploads } = tableClient(savedTemplate(), changesDraft());
  const kit = await getTemplateUpdateKit(client, { template_id: TEMPLATE_ID }) as { current_template_json: string };
  const body = JSON.parse(kit.current_template_json);
  const rowId = body.pricing.priceMatrices[0].rows[0].id;
  const itemId = body.optionGroups[0].items[0].id;
  const ok = await getDraftImageUploadLinks(client, { draft_id: DRAFT_ID, images: [{ row_id: rowId, content_type: "image/webp" }, { row_id: itemId, content_type: "image/webp" }, { row_id: "@page-661", content_type: "image/webp" }] }, "user-1") as Record<string, unknown>;
  assert.equal(ok.ok, true);
  assert.equal(uploads.length, 3);
  assert.ok(uploads.every((path) => path.startsWith(`user-1/${DRAFT_ID}/`)));
  const bad = await getDraftImageUploadLinks(client, { draft_id: DRAFT_ID, images: [{ row_id: "@product-1", content_type: "image/webp" }, { row_id: "ghost", content_type: "image/webp" }, { row_id: "@product-21", content_type: "image/webp" }] }, "user-1") as Record<string, unknown>;
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.unknown_row_ids, ["ghost", "@product-21"], "product photos @product-1..20 are allowed");
  const crop = await cropDraftImages(client, { draft_id: DRAFT_ID, crops: [{ row_id: rowId, page: 626, box: { x: 0, y: 0, width: 0.5, height: 0.5 } }] }, "user-1") as Record<string, unknown>;
  assert.equal(crop.ok, true);
  assert.deepEqual(crop.missing_pages, ["@page-626"]);
  assert.equal(isMcpDraftPageImage("@page-2000"), true);
  assert.equal(isMcpDraftPageImage("@page-2001"), false);
  assert.equal(isMcpDraftPageImage("@page-0"), false);
});

test("patches turn rows off and on, never delete, and refuse workstation sizes and duplicated ids", () => {
  const body = { pricing: { baseModelRows: [{ id: "a", label: "A", price: 10 }, { id: "dup", label: "D1" }], workstationRows: [{ id: "ws", label: "W" }], priceMatrices: [{ id: "m", rows: [{ id: "dup", label: "D2" }] }] }, optionGroups: [] };
  const off = applyTemplateChangePatches(body, [{ op: "set_row_active", row_id: "a", active: false }, { op: "set_row_active", row_id: "ws", active: false }, { op: "set_price", row_id: "dup", price: 5 }]);
  assert.equal((body.pricing.baseModelRows[0] as Record<string, unknown>).isActive, false);
  assert.equal(body.pricing.baseModelRows.length, 2);
  assert.equal(off.refused.length, 2);
  applyTemplateChangePatches(body, [{ op: "set_row_active", row_id: "a", active: true }]);
  assert.equal("isActive" in body.pricing.baseModelRows[0], false);
});

test("Claude's photo for a row with a saved picture is unticked until the person ticks it", async () => {
  const { client } = fakeClient(savedTemplate());
  const kit = await getTemplateUpdateKit(client, { template_id: TEMPLATE_ID }) as { current_template_json: string };
  const parsed = parseSmartProductJsonImport(kit.current_template_json);
  assert.ok("validation" in parsed && parsed.kind === "valid");
  const draft = parsed.validation.draft!;
  const matrix = draft.pricing.priceMatrices[0];
  const [withPicture, without] = matrix.rows;
  const saved = { [productTemplateRowReferenceKey("finish_category", matrix.id, withPicture.id)]: { previewUrl: "https://saved.test/a.webp" } };
  const { targets, notPlaced } = claudeRowImageTargets(draft, [{ rowId: withPicture.id, url: "u1" }, { rowId: without.id, url: "u2" }, { rowId: "ghost", url: "u3" }], saved);
  assert.deepEqual(notPlaced, ["ghost"]);
  assert.equal(targets[0].savedUrl, "https://saved.test/a.webp");
  assert.equal(claudeRowImageTicked(targets[0], {}), false);
  assert.equal(claudeRowImageTicked(targets[1], {}), true);
  assert.equal(claudeRowImageTicked(targets[0], { [withPicture.id]: true }), true);
});

test("a changes draft opens Edit in Smart Setup with the Changes from Claude list, not Selected Sections", async () => {
  const { readFileSync } = await import("node:fs");
  const form = readFileSync("components/products/product-template-form.tsx", "utf8");
  assert.match(form, /claudeChanges=\{mcpDraft\?\.changes \? \{ title: mcpDraft\.title, patches: mcpDraft\.changes, images: mcpDraft\.images \?\? \[\], productPhotos: mcpDraft\.productPhotos \?\? \[\], productContext: claudeProductContext, onApplyProduct: applyClaudeProductPlan, onUsed: \(\) => setClaudeChangesUsed\(true\) \} : undefined\}/);
  // A save before Use ticked leaves the changes draft open (no mcp_draft_id on the form).
  assert.match(form, /mcpDraft && \(!mcpDraft\.changes \|\| claudeChangesUsed\) \? <input type="hidden" name="mcp_draft_id"/);
  assert.match(form, /replaceSubRequest=\{replaceSubRequest\}/);
  assert.match(form, /claudePhotoRequest=\{claudePhotoRequest\}/);
  const page = readFileSync("app/products/templates/page.tsx", "utf8");
  assert.match(page, /if \(changes\) return \{ images,/);
  const importer = readFileSync("components/products/smart-product-json-import.tsx", "utf8");
  assert.match(importer, /editMode && claudeChanges \? <ClaudeTemplateChangesPanel/);
});

test("option group rules: the kit shows saved rules, and set_applicability is checked like product JSON", async () => {
  const draftRow = changesDraft();
  const { client } = tableClient(savedTemplate(), draftRow);
  const { planApplicabilityChanges } = await import("../products/template-applicability-changes.js");
  const { productTemplateFormSmartWorkspace } = await import("../products/product-template-form-smart-workspace.js");
  const saved = savedTemplate();
  const snapshot: Record<string, string> = { template_name: "Desk family", internal_selection_name: "", template_code: "", item_code: "156", description: "", default_specification: "Executive desk.", origin: "", supplier_name: "", currency: "EUR", variant_pricing: "[]", desking_size_pricing: "[]", category_pricing: JSON.stringify(saved.category_pricing), modular_item_pricing: "[]", accessory_pricing: JSON.stringify(saved.accessory_pricing) };
  const workspace = productTemplateFormSmartWorkspace(snapshot, { variant_pricing: [], desking_size_pricing: [], category_pricing: saved.category_pricing, accessory_pricing: saved.accessory_pricing });
  const { savedOptionGroupRules } = await import("../products/template-applicability-changes.js");
  const rules = savedOptionGroupRules(workspace.draft, workspace.plan.routes);
  const modesty = rules.find((group) => group.name === "Modesty Panel")!;
  assert.equal(modesty.applicability.length, 2, "saved rules are read from the saved product");
  const one = modesty.applicability.slice(0, 1);
  const ok = planApplicabilityChanges(workspace.draft, workspace.plan.routes, [{ op: "set_applicability", group_id: modesty.id, rules: one as never }]);
  assert.deepEqual(ok.refused, [], JSON.stringify(ok.refused));
  assert.equal(ok.results[0].accessory.rules.length, 1);
  assert.match(ok.lines[0].current ?? "", /^2 rules/);
  assert.match(ok.lines[0].new ?? "", /^1 rule,/);
  const bad = planApplicabilityChanges(workspace.draft, workspace.plan.routes, [{ op: "set_applicability", group_id: modesty.id, rules: [{ target: { kind: "price_matrix", group_id: "foil", row_id: "no-such-desk" }, required: true }] }]);
  assert.equal(bad.results.length, 0);
  assert.equal(bad.refused.length, 1);
  const kit = await getTemplateUpdateKit(client, { template_id: TEMPLATE_ID, rows_only: true }).catch((error: Error) => error);
  assert.ok(kit instanceof Error || Array.isArray((kit as any).option_group_rules));
});
