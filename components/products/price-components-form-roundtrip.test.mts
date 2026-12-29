import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseBaseModelPricingJson } from "../../lib/products/base-model-pricing-parser.js";
import { parseAccessoryPricingJson } from "../../lib/products/accessory-pricing-parser.js";
import { parseWorkstationPricingJson } from "../../lib/products/workstation-pricing-parser.js";
import { categoryPricingValue } from "../../lib/products/category-pricing-value.js";
import { productTemplateFormSmartWorkspace } from "../../lib/products/product-template-form-smart-workspace.js";
import { mapDraftBaseModelPricing } from "../../lib/products/product-template-draft-base-model-adapter.js";
import { mapDraftOptionGroupsToAccessories } from "../../lib/products/product-template-draft-accessory-adapter.js";
import { applyTemplateChangePatches } from "../../lib/products/template-change-patches.js";
import { brandPriceTargets } from "../../lib/products/supplier-price-targets.js";

/**
 * Form submit round trip for row parts (price_components): saved JSON -> the Product Template pricing editor (rendered, as on screen)
 * -> the hidden field it submits -> the server's save parser. Open -> Save, and Smart Setup "Save Changes", must never drop the parts.
 */
async function loadTestModule<T>(path: string, dependencies: Record<string, unknown>): Promise<T> {
  const url = new URL(path, import.meta.url);
  const require = createRequire(url);
  const output = ts.transpileModule(await readFile(url, "utf8"), { fileName: fileURLToPath(url), compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const compiled = { exports: {} };
  new Function("require", "module", "exports", output)((name: string) => {
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    return require(name.startsWith("@/") ? fileURLToPath(new URL(`../../${name.slice(2)}`, import.meta.url)) : name);
  }, compiled, compiled.exports);
  return compiled.exports as T;
}
const mocks = { "next/navigation": { useRouter() { return { refresh() {}, push() {} }; }, usePathname() { return "/"; }, useSearchParams() { return new URLSearchParams(); } } };
const tables = await loadTestModule<typeof import("./variant-pricing-tables.js")>("./variant-pricing-tables.tsx", mocks);
const desking = await loadTestModule<typeof import("./desking-size-pricing-table.js")>("./desking-size-pricing-table.tsx", mocks);

const decode = (value: string) => value.replace(/&quot;/g, "\"").replace(/&#x27;/g, "'").replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** The value the editor would submit in its hidden field. */
function submitted(html: string, name: string): string {
  const match = new RegExp(`<input type="hidden" name="${name}" value="([^"]*)"`).exec(html);
  assert.ok(match, `hidden field ${name} not rendered`);
  return decode(match[1]);
}
const parts = [{ code: "111 606", quantity: 1 }, { code: "111 656", quantity: 2 }];
const common = { templateIsPersisted: true, templateId: "oxi", brandDefaultCurrency: "EUR", templateCurrency: "EUR" };
type Items = Array<{ items?: Array<Record<string, unknown>> } & Record<string, unknown>>;
const itemsOf = (groups: unknown) => (groups as Items).flatMap((group) => Array.isArray(group.items) ? group.items : [group]);

test("Base/Model: open -> Save keeps price_components through the editor and the server parser", () => {
  const saved = [{ id: "qdesk", pricing_type: "base_model_group", group_name: "OXI Q", is_active: true, sort_order: 0, items: [
    { id: "single", variant_name: "Q Desk", supplier_price_list_code: "111 606", price: 391, currency: "EUR", is_active: true, sort_order: 0 },
    { id: "run3", variant_name: "Q Desk Run 3", supplier_price_list_code: "111 606", price: 933, currency: "EUR", importantRequirements: ["Order 111 606 + 2 x 111 656"], price_components: parts, is_active: true, sort_order: 1 },
  ] }];
  const html = renderToStaticMarkup(createElement(tables.VariantPricingTable, { ...common, rows: saved }));
  const persisted = itemsOf(parseBaseModelPricingJson(submitted(html, "variant_pricing")));
  assert.deepEqual(persisted.find((row) => row.id === "run3")?.price_components, parts);
  assert.equal("price_components" in persisted.find((row) => row.id === "single")!, false);
  // And the saved result still prices the run row from its parts.
  const target = brandPriceTargets([{ id: "oxi", brand_id: "las", template_name: "OXI", pricing_version: 1, currency: "EUR", variant_pricing: parseBaseModelPricingJson(submitted(html, "variant_pricing")) }]).find((item) => item.row_id === "run3")!;
  assert.deepEqual(target.components?.map((part) => [part.raw_code, part.quantity]), [["111 606", 1], ["111 656", 2]]);
});

test("Smart Setup Save Changes: a set_price_components change survives the editor and the server parser", () => {
  const saved = [{ id: "qdesk", pricing_type: "base_model_group", group_name: "OXI Q", is_active: true, sort_order: 0, items: [{ id: "run3", variant_name: "Q Desk Run 3", supplier_price_list_code: "111 606", price: 933, currency: "EUR", is_active: true, sort_order: 0 }] }];
  const workspace = productTemplateFormSmartWorkspace({ desking_size_pricing: "[]", category_pricing: "[]", modular_item_pricing: "[]", accessory_pricing: "[]", currency: "EUR", variant_pricing: JSON.stringify(saved) });
  const body = structuredClone(workspace.draft) as unknown as Record<string, unknown>;
  const { lines, refused } = applyTemplateChangePatches(body, [{ op: "set_price_components", row_id: "run3", parts }]);
  assert.deepEqual(refused, []); assert.equal(lines.length, 1);
  const mapped = mapDraftBaseModelPricing(body as unknown as typeof workspace.draft);
  const html = renderToStaticMarkup(createElement(tables.VariantPricingTable, { ...common, rows: mapped.groups }));
  assert.deepEqual(itemsOf(parseBaseModelPricingJson(submitted(html, "variant_pricing"))).find((row) => row.id === "run3")?.price_components, parts);
});

test("Accessory items keep price_components through the editor and the server parser", () => {
  const saved = [{ id: "acc", group_name: "Add-ons", is_active: true, sort_order: 0, items: [{ id: "kit", item_name: "Bench kit", supplier_price_list_code: "111 700", price: 120, currency: "EUR", price_components: parts, is_active: true, sort_order: 0 }] }];
  const html = renderToStaticMarkup(createElement(tables.AccessoryPricingTable, { ...common, rows: saved }));
  const persisted = itemsOf(parseAccessoryPricingJson(submitted(html, "accessory_pricing"), [], [], []));
  assert.deepEqual(persisted.find((row) => row.id === "kit")?.price_components, parts);
  // Smart Setup reopen -> apply keeps them too.
  const workspace = productTemplateFormSmartWorkspace({ desking_size_pricing: "[]", category_pricing: "[]", modular_item_pricing: "[]", variant_pricing: "[]", currency: "EUR", accessory_pricing: JSON.stringify(saved) });
  assert.deepEqual(itemsOf(mapDraftOptionGroupsToAccessories(workspace.draft).groups).find((row) => row.id === "kit")?.price_components, parts);
});

test("Matrix and direct Modular rows keep price_components through the editors and the server parser (kept, even where the check reports them)", () => {
  const matrix = [{ id: "fin", group_name: "Finishes", price_categories: ["cat_a"], price_columns: [{ id: "cat_a", label: "Cat A", dimension_code: "cat_a" }], is_active: true, sort_order: 0, items: [{ id: "m1", variant_name: "M1", supplier_price_list_code: "111 800", prices: { cat_a: 10 }, currency: "EUR", price_components: parts, is_active: true, sort_order: 0 }] }];
  const matrixHtml = renderToStaticMarkup(createElement(tables.CategoryPricingTable, { ...common, rows: matrix }));
  const direct = [{ id: "mod", group_name: "Modules", pricing_type: "modular_group", modular_pricing_mode: "direct", price_categories: [], is_active: true, sort_order: 0, items: [{ id: "d1", variant_name: "Starter", supplier_price_list_code: "111 606", price: 391, currency: "EUR", modular_role: "starter", price_components: parts, is_active: true, sort_order: 0 }] }];
  const modularHtml = renderToStaticMarkup(createElement(tables.ModularItemPricingTable, { ...common, rows: direct }));
  const persisted = itemsOf(categoryPricingValue(submitted(matrixHtml, "category_pricing"), submitted(modularHtml, "modular_item_pricing"), "{}"));
  assert.deepEqual(persisted.find((row) => row.id === "m1")?.price_components, parts);
  assert.deepEqual(persisted.find((row) => row.id === "d1")?.price_components, parts);
});

test("Workstation rows keep price_components through the editor and the server parser", () => {
  const saved = [{ id: "ws", pricing_type: "workstation_group", group_name: "Benches", is_active: true, sort_order: 0, items: [{ id: "w1", label: "Bench 2", length: 120, depth: 70, height: 74, base_supplier_price_list_code: "111 606", default_price: 391, additional_price: 271, currency: "EUR", price_components: parts, is_active: true, sort_order: 0 }] }];
  const html = renderToStaticMarkup(createElement(desking.DeskingSizePricingTable, { ...common, rows: saved }));
  assert.deepEqual(itemsOf(parseWorkstationPricingJson(submitted(html, "desking_size_pricing"))).find((row) => row.id === "w1")?.price_components, parts);
});
