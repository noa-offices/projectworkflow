import assert from "node:assert/strict";
import test from "node:test";
import { parseSmartProductJsonImport } from "../products/smart-product-json-import.js";
import { smartSetupDraftApplyCheck } from "../products/smart-setup-apply-gate.js";
import { mapSmartDraftForApply } from "../products/smart-setup-apply-preview.js";
import { reviewedProductTemplateDraftForApply } from "../products/smart-product-review.js";
import { enosiLikeJson } from "../products/testing/enosi-like-draft.js";
import { checkTemplateUpdateJson, getTemplateUpdateKit, saveTemplateUpdateDraft } from "./template-update.js";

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
  const kit = await getTemplateUpdateKit(client, { template_id: TEMPLATE_ID });
  const json = JSON.parse(kit.current_template_json);
  assert.equal(json.pricing.priceMatrices.length, 2);
  assert.match(kit.how_to_use, /Leaving a row out does not delete it/);
});

test("the check lists each changed field with current and new values, and nothing is reported when unchanged", async () => {
  const { client } = fakeClient(savedTemplate());
  const kit = await getTemplateUpdateKit(client, { template_id: TEMPLATE_ID });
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
  const kit = await getTemplateUpdateKit(client, { template_id: TEMPLATE_ID });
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
  assert.match(form, /initialSelectedSectionsJson=\{mcpDraft && template && mcpDraft.kind === "template_update" \? mcpDraft.json : undefined\}/);
  const page = readFileSync("app/products/templates/page.tsx", "utf8");
  assert.match(page, /mcpDraft\?\.kind === "template_update"\) && mcpDraft\.targetId === template\.id/);
  const dialog = readFileSync("components/products/manufacturer-selected-sections-dialog.tsx", "utf8");
  assert.match(dialog, /useState\(initialRawJson \?\? ""\)/);
  assert.match(dialog, /if \(autoCompared\.current \|\| !initialRawJson\) return; autoCompared\.current = true; validate\(\);/);
});
