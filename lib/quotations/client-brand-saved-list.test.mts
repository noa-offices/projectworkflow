import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { summarizeDifferences } from "../local/quotation-conflict";
import type { LocalQuotationItem, LocalQuotationWorkspace } from "../local/quotation-workspace";
import { canOfferAddToList, clientBrandSuggestions, savedBrandCountryFor, withSavedCountry, type ClientBrandChoice } from "./client-brand-bulk";
import { formatBrandOriginSupplier } from "./format-quotation-row";

const require = createRequire(import.meta.url);
const root = new URL("../../", import.meta.url);
const source = (path: string) => readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");

const saved = [{ name: "LAS Projects", country: "Italy" }, { name: "Studio One", country: null }, { name: "Nordic", country: "Norway" }];
const choice = (patch: Partial<ClientBrandChoice>): ClientBrandChoice => ({ brand: "custom", brandText: "LAS Projects", origin: "keep", originText: "", ...patch });

test("a saved brand fills the country only while the country is left as the real one", () => {
  assert.equal(savedBrandCountryFor(" las projects ", saved), "Italy");
  assert.equal(savedBrandCountryFor("Studio One", saved), null);
  assert.equal(savedBrandCountryFor("Unknown", saved), null);
  assert.deepEqual(withSavedCountry(choice({}), saved, false), { choice: choice({ origin: "custom", originText: "Italy" }), countryFromList: true });
  assert.deepEqual(withSavedCountry(choice({ brandText: "Studio One" }), saved, false), { choice: choice({ brandText: "Studio One" }), countryFromList: false });
});

test("a country the user chose is never overwritten", () => {
  for (const chosen of [choice({ origin: "custom", originText: "Spain" }), choice({ origin: "hidden" })]) {
    assert.deepEqual(withSavedCountry(chosen, saved, false), { choice: chosen, countryFromList: false });
  }
});

test("a country the list filled in follows the picked brand", () => {
  const filled = choice({ origin: "custom", originText: "Italy" });
  assert.deepEqual(withSavedCountry({ ...filled, brandText: "Nordic" }, saved, true).choice, choice({ brandText: "Nordic", origin: "custom", originText: "Norway" }));
  for (const next of [{ ...filled, brandText: "Studio One" }, { ...filled, brandText: "" }, { ...filled, brand: "keep" as const }, { ...filled, brand: "hidden" as const }]) {
    const result = withSavedCountry(next, saved, true);
    assert.deepEqual([result.choice.origin, result.choice.originText, result.countryFromList], ["keep", "", false]);
  }
});

test("adding to the list is offered only for a new custom name", () => {
  assert.equal(canOfferAddToList(choice({ brandText: "  las PROJECTS " }), saved), false);
  assert.equal(canOfferAddToList(choice({ brandText: "New Name" }), saved), true);
  assert.equal(canOfferAddToList(choice({ brandText: "   " }), saved), false);
  for (const brand of ["keep", "hidden"] as const) assert.equal(canOfferAddToList(choice({ brand, brandText: "New Name" }), saved), false);
});

const row = (name: string) => ({ source_component_data: { client_facing: { brand: { mode: "custom", value: name } } }, origin_snapshot: null }) as never;

test("saved names come first, then names used on the quotation, without duplicates", () => {
  assert.deepEqual(clientBrandSuggestions([row("studio one"), row("Own Name")], saved).brands, ["LAS Projects", "Studio One", "Nordic", "Own Name"]);
});

const item = { id: "a", item_type: "product", line_style: "normal", source_component_data: null, brand_name_snapshot: "Realbrand", origin_snapshot: "Realland", supplier_name_snapshot: null } as never;

test("the dialog still works with no saved list and offers no tick box until a new name is typed", () => {
  const { ClientBrandDialog } = require("../../components/quotations/client-brand-dialog");
  const html = renderToStaticMarkup(createElement(ClientBrandDialog, { rows: [item], allItems: [item], status: "draft", savedBrands: [], onApply: () => undefined, onClose: () => undefined }));
  assert.ok(html.includes("Apply to 1 row"));
  assert.ok(!html.includes("Also add this name to the saved list"));
  const named = { ...(item as object), source_component_data: { client_facing: { brand: { mode: "custom", value: "Fresh Name" } } } } as never;
  const offered = renderToStaticMarkup(createElement(ClientBrandDialog, { rows: [named], allItems: [named], status: "draft", savedBrands: [], onApply: () => undefined, onClose: () => undefined }));
  assert.match(offered, /<input type="checkbox"(?![^>]*checked)[^>]*\/>\s*Also add this name to the saved list/, "offered, and unticked");
});

test("the save-conflict review lists a client brand difference", () => {
  const workspace = (data: unknown) => ({
    title: "T", status: "draft", currency: "AED", vat_percent: 5, totals: { subtotal: 0, grand_total: 0 }, sections: [],
    items: [{ section_id: null, item_name_snapshot: "Chair", qty: 1, unit_price: 1, source_component_data: data } as LocalQuotationItem],
  }) as unknown as LocalQuotationWorkspace;
  const shown = { client_facing: { brand: { mode: "hidden" } } };
  assert.deepEqual(summarizeDifferences(workspace(shown), workspace(null)).itemChanges.map((change) => change.changes), [["Client brand changed"]]);
  assert.deepEqual(summarizeDifferences(workspace({ other: 1 }), workspace(null)).itemChanges, []);
});

// The real actions and loader over a fake database.
let role = "designer";
let rows: Array<{ id: string; name: string; default_country: string | null; is_active: boolean }> = [];
let failure: { code: string; message: string } | null = null;
const writes: unknown[] = [];
function query() {
  let inserted: Record<string, unknown> | null = null;
  let updated: Record<string, unknown> | null = null;
  const result = () => {
    if (failure) return { data: null, error: failure };
    if (inserted) {
      if (rows.some((entry) => entry.name.toLowerCase() === String(inserted!.name).toLowerCase())) return { data: null, error: { code: "23505", message: "duplicate key secret detail" } };
      writes.push(inserted);
      return { data: inserted, error: null };
    }
    if (updated) { writes.push(updated); return { data: [{ id: "1" }], error: null }; }
    return { data: rows, error: null };
  };
  const builder = {
    select: () => builder, eq: () => builder, order: () => builder, single: () => builder, returns: () => builder,
    insert: (value: Record<string, unknown>) => { inserted = value; return builder; },
    update: (value: Record<string, unknown>) => { updated = value; return builder; },
    then: (resolve: (value: unknown) => void) => resolve(result()),
  };
  return builder;
}
for (const [name, exports] of Object.entries({
  "@/lib/auth": { requireActiveUser: async () => ({ profile: { role } }) },
  "@/lib/supabase/server": { createClient: async () => ({ from: () => query() }) },
  "next/navigation": { redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); } },
})) {
  const filename = require.resolve(name);
  require.cache[filename] = { id: filename, filename, loaded: true, exports } as never;
}
const lists = require("./client-brand-names");
const actions = require("../../app/settings/client-brands/actions");

test("the loader returns active names, and nothing when the table is missing", async () => {
  rows = [{ id: "1", name: "LAS Projects", default_country: "Italy", is_active: true }];
  failure = null;
  assert.deepEqual(await lists.loadActiveClientBrandNames(), [{ name: "LAS Projects", country: "Italy" }]);
  failure = { code: "PGRST205", message: "no table" };
  assert.deepEqual(await lists.loadActiveClientBrandNames(), []);
});

test("adding trims, accepts an existing name, refuses a switched-off one and hides database errors", async () => {
  failure = null; role = "designer"; writes.length = 0;
  rows = [{ id: "1", name: "Old", default_country: "Italy", is_active: true }, { id: "2", name: "Retired", default_country: null, is_active: false }];
  assert.deepEqual(await actions.addClientBrandName({ name: "  Fresh ", country: " " }), { ok: true, brand: { name: "Fresh", country: null } });
  assert.deepEqual(writes, [{ name: "Fresh", default_country: null }]);
  assert.deepEqual(await actions.addClientBrandName({ name: "old" }), { ok: true, brand: { name: "Old", country: "Italy" } });
  assert.match((await actions.addClientBrandName({ name: "retired" })).message, /switched off/);
  assert.equal((await actions.addClientBrandName({ name: "   " })).ok, false);
  failure = { code: "42P01", message: "relation missing" };
  assert.deepEqual(await actions.addClientBrandName({ name: "X" }), { ok: false, message: "The saved brand list is not set up yet." });
  failure = { code: "XX000", message: "secret detail" };
  assert.doesNotMatch((await actions.addClientBrandName({ name: "X" })).message, /secret/);
  failure = null; role = "viewer";
  assert.equal((await actions.addClientBrandName({ name: "X" })).ok, false);
});

test("only managing roles can change the list", async () => {
  failure = null; writes.length = 0;
  const form = new FormData();
  form.set("id", "1"); form.set("name", "New"); form.set("country", "Italy"); form.set("active", "false");
  const changes = [actions.renameClientBrandName, actions.setClientBrandNameCountry, actions.setClientBrandNameActive];
  role = "designer";
  for (const change of changes) await assert.rejects(change(form), /messageType=error/);
  assert.equal(writes.length, 0);
  role = "procurement_manager";
  for (const change of changes) await assert.rejects(change(form), /messageType=success/);
  assert.deepEqual(writes, [{ name: "New" }, { default_country: "Italy" }, { is_active: false }]);
});

test("procurement code never touches the saved list, and its formatter is unchanged", () => {
  const files = execFileSync("git", ["ls-files", "app", "components", "lib"], { cwd: root, encoding: "utf8" }).split("\n")
    .filter((path) => /procurement|rfq|purchase|vendor|generate-po|format-quotation-row/i.test(path) && /\.(ts|tsx)$/.test(path));
  assert.ok(files.length > 3);
  for (const path of files) assert.doesNotMatch(source(path), /client_brand_names|client-brand-names|settings\/client-brands|ClientBrandName/, path);
  assert.deepEqual(formatBrandOriginSupplier({ brandName: "A", origin: "B", supplier: "C" }).primaryLine, "A - B");
});

test("the migration is guarded, has no delete or anon access and touches only its own table", () => {
  const sql = source("supabase/migrations/20261224120000_client_brand_names.sql");
  const code = sql.replace(/--.*$/gm, "").toLowerCase();
  assert.match(code, /enable row level security/);
  assert.doesNotMatch(code, /for\s+delete|delete\s+from|drop\s+table/);
  assert.doesNotMatch(code, /grant[^;]*\banon\b/);
  assert.doesNotMatch(code, /grant[^;]*\bdelete\b/);
  const tables = [...code.matchAll(/(?:create table if not exists|alter table|on|from|into|update)\s+public\.([a-z_]+)\b(?!\()/g)].map((match) => match[1]);
  assert.ok(tables.length > 3);
  assert.deepEqual([...new Set(tables)], ["client_brand_names"]);
});
