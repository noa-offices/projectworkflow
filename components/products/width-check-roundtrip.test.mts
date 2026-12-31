/* eslint-disable @typescript-eslint/no-explicit-any -- loose reads of saved JSON in tests */
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseAccessoryPricingJson } from "../../lib/products/accessory-pricing-parser.js";
import { productTemplateFormSmartWorkspace } from "../../lib/products/product-template-form-smart-workspace.js";
import { mapDraftOptionGroupsToAccessories } from "../../lib/products/product-template-draft-accessory-adapter.js";
import { applyTemplateChangePatches, templateChangesPayload } from "../../lib/products/template-change-patches.js";
import { applyChangesToSavedPricing } from "../../lib/products/template-changes-simulation.js";
import { parseSmartProductJsonImport } from "../../lib/products/smart-product-json-import.js";
import { simulateConfiguration } from "../../lib/products/configuration-simulation.js";
import { eliteTemplate, ELITE_WIDTH_CHECK } from "../../lib/products/testing/elite-cabinets-fixture.js";

/**
 * Cabinet width check (width_check on a top's option group) on every save path: the Product Template accessory editor
 * (rendered) -> its hidden field -> the server parser; Smart Setup reopen -> Apply; product JSON import (widthCheck);
 * and the connector's set_width_check change, on screen (Save Changes) and in simulate_configuration.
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
const decode = (value: string) => value.replace(/&quot;/g, "\"").replace(/&#x27;/g, "'").replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
function submitted(html: string, name: string): string {
  const match = new RegExp(`<input type="hidden" name="${name}" value="([^"]*)"`).exec(html);
  assert.ok(match, `hidden field ${name} not rendered`);
  return decode(match[1]);
}
const common = { templateIsPersisted: true, templateId: "elite", brandDefaultCurrency: "EUR", templateCurrency: "EUR" };
const BASE = eliteTemplate().variant_pricing;
const topOf = (groups: unknown) => (groups as any[]).find((group) => group.id === "topsides");

function workspaceOf(template: ReturnType<typeof eliteTemplate>) {
  return productTemplateFormSmartWorkspace({
    template_name: template.template_name, desking_size_pricing: "[]", category_pricing: "[]", modular_item_pricing: "[]", currency: "EUR",
    variant_pricing: JSON.stringify(template.variant_pricing), accessory_pricing: JSON.stringify(template.accessory_pricing),
  } as never, template as never);
}

test("Product Template editor: open -> Save keeps width_check through the hidden field and the server parser", () => {
  const template = eliteTemplate({ widthCheck: true });
  const html = renderToStaticMarkup(createElement(tables.AccessoryPricingTable, { ...common, rows: template.accessory_pricing as never }));
  const persisted = parseAccessoryPricingJson(submitted(html, "accessory_pricing"), BASE, [], []);
  assert.deepEqual(topOf(persisted).width_check, ELITE_WIDTH_CHECK);
  // Groups without a width check stay as they were (no new key).
  assert.ok(persisted.filter((group: any) => group.id !== "topsides").every((group: any) => !("width_check" in group) || group.width_check === undefined));
  const plain = renderToStaticMarkup(createElement(tables.AccessoryPricingTable, { ...common, rows: eliteTemplate().accessory_pricing as never }));
  assert.equal(JSON.stringify(parseAccessoryPricingJson(submitted(plain, "accessory_pricing"), BASE, [], [])).includes("width_check"), false);
});

test("Smart Setup reopen -> Apply keeps width_check (saved -> draft widthCheck -> saved)", () => {
  const workspace = workspaceOf(eliteTemplate({ widthCheck: true }));
  assert.deepEqual(workspace.draft.optionGroups.find((group) => group.id === "topsides")?.widthCheck, ELITE_WIDTH_CHECK);
  assert.deepEqual(topOf(mapDraftOptionGroupsToAccessories(workspace.draft, workspace.plan).groups).width_check, ELITE_WIDTH_CHECK);
  const plain = workspaceOf(eliteTemplate());
  assert.ok(mapDraftOptionGroupsToAccessories(plain.draft, plain.plan).groups.every((group) => !("width_check" in group)));
});

test("product JSON import accepts widthCheck on an option group and refuses unknown groups, rows or tops", () => {
  const workspace = workspaceOf(eliteTemplate({ widthCheck: true }));
  const good = parseSmartProductJsonImport(JSON.stringify(workspace.draft));
  assert.equal(good.kind, "valid");
  assert.deepEqual((good as any).validation.draft.optionGroups.find((group: any) => group.id === "topsides").widthCheck, ELITE_WIDTH_CHECK);
  const bad = structuredClone(workspace.draft) as any;
  bad.optionGroups.find((group: any) => group.id === "topsides").widthCheck = { sum_group_ids: ["lowcab", "nogroup"], span_mm: { r056: 900, zzz: 450 }, required_span_mm: { s599: 900, x044: 900 } };
  const refused = parseSmartProductJsonImport(JSON.stringify(bad));
  assert.equal(refused.kind, "validation");
  const messages = (refused as any).validation.errors.map((issue: any) => `${issue.path}: ${issue.message}`).join("\n");
  assert.match(messages, /widthCheck: sum_group_ids: no group "nogroup"/);
  assert.match(messages, /span_mm\.zzz is not a row or item/);
  assert.match(messages, /required_span_mm\.x044 is not an item of this top group/);
});

test("connector set_width_check: Save Changes on screen saves it; simulate_configuration uses it from the pending draft", () => {
  const template = eliteTemplate();
  const workspace = workspaceOf(template);
  const body = structuredClone(workspace.draft) as unknown as Record<string, unknown>;
  const patch = { op: "set_width_check" as const, group_id: "topsides", width_check: ELITE_WIDTH_CHECK };
  const { lines, refused } = applyTemplateChangePatches(body, [patch]);
  assert.deepEqual(refused, []);
  assert.deepEqual(lines.map((line) => [line.what, line.current]), [["Width check", null]]);
  assert.match(String(lines[0].new), /^adds lowcab \+ mediumcab \+ addlow \+ addmedium; 22 cabinet widths; 10 tops 90-270 cm\. Changed: r044 450 mm, .*s615 2700 mm$/);
  // Save Changes writes it through the same adapter, editor and server parser.
  const mapped = mapDraftOptionGroupsToAccessories(body as never, workspace.plan).groups;
  const html = renderToStaticMarkup(createElement(tables.AccessoryPricingTable, { ...common, rows: mapped as never }));
  assert.deepEqual(topOf(parseAccessoryPricingJson(submitted(html, "accessory_pricing"), BASE, [], [])).width_check, ELITE_WIDTH_CHECK);
  // A changes draft keeps the patch, and simulate applies it in memory.
  assert.deepEqual(templateChangesPayload({ mode: "changes", patches: [patch] })?.patches, [patch]);
  const applied = applyChangesToSavedPricing(template, workspace, [patch]);
  assert.deepEqual(applied.used, ["set_width_check topsides"]);
  const result: any = simulateConfiguration({ template: { ...template, ...applied.pricing } as never, selection: { variant_row_id: "r056" }, ticks: [{ item_id: "s603" }] });
  assert.deepEqual(result.warnings, ["Top and Final Side Panels: Cabinets 90 / 270 cm. This top needs 180 cm more cabinets."]);
  assert.deepEqual(result.add_to_local_workspace, { enabled: true });
  // Wrong ids are refused with the reason; null removes an existing check.
  const wrong = applyTemplateChangePatches(structuredClone(workspace.draft) as never, [{ op: "set_width_check", group_id: "topsides", width_check: { sum_group_ids: ["lowcab"], span_mm: { x044: 450 }, required_span_mm: { s599: 900 } } }]);
  assert.match(wrong.refused.join(" "), /span_mm\.x044 is not a row or item/);
  const withCheck = workspaceOf(eliteTemplate({ widthCheck: true }));
  const removed = structuredClone(withCheck.draft) as unknown as Record<string, unknown>;
  assert.deepEqual(applyTemplateChangePatches(removed, [{ op: "set_width_check", group_id: "topsides", width_check: null }]).refused, []);
  assert.ok(mapDraftOptionGroupsToAccessories(removed as never, withCheck.plan).groups.every((group) => !("width_check" in group)));
});

test("the Smart Setup width check editor renders the saved values and its problems", async () => {
  const editor = await loadTestModule<typeof import("./width-check-editor.js")>("./width-check-editor.tsx", mocks);
  const template = eliteTemplate({ widthCheck: true });
  const top = topOf(template.accessory_pricing);
  const sources = [
    ...(template.variant_pricing as any[]).map((group) => ({ kind: "Base / Model", group })),
    ...(template.accessory_pricing as any[]).filter((group) => group.id !== "topsides").map((group) => ({ kind: "Accessory", group })),
  ];
  const html = renderToStaticMarkup(createElement(editor.WidthCheckEditor, { group: top, sources, onChange() {} }));
  assert.match(html, /Cabinet width check/);
  assert.match(html, /Adds 4 groups · 22 cabinet widths · 10 tops/);
  const empty = renderToStaticMarkup(createElement(editor.WidthCheckEditor, { group: { ...top, width_check: undefined }, sources, onChange() {} }));
  assert.match(empty, /Add width check/);
  const wrong = renderToStaticMarkup(createElement(editor.WidthCheckEditor, { group: { ...top, width_check: { sum_group_ids: ["lowcab"], span_mm: {}, required_span_mm: {} } }, sources, onChange() {} }));
  assert.match(wrong, /required_span_mm needs the width each top is made for/);
});
