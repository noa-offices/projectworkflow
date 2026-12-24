import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { withClientFacing, type ClientFacing } from "./client-facing-brand";
import { clientDeliveryHeading, clientDocumentBrandOrigin } from "./client-facing-columns";
import { buildEffectiveDocumentGroups } from "./document-grouping";

const custom = (value: string) => ({ mode: "custom", value }) as const;
const hidden = { mode: "hidden" } as const;
const facing = (patch: Partial<ClientFacing>) => withClientFacing({}, patch).client_facing;

// Every state with what the client may see of brand and country.
const states = [
  { name: "original", client_facing: undefined, brand: "Realbrand", origin: "Realland" },
  { name: "custom brand", client_facing: facing({ brand: custom("Shownbrand") }), brand: "Shownbrand", origin: "Realland" },
  { name: "hidden brand", client_facing: facing({ brand: hidden }), brand: null, origin: "Realland" },
  { name: "custom country", client_facing: facing({ origin: custom("Shownland") }), brand: "Realbrand", origin: "Shownland" },
  { name: "hidden country", client_facing: facing({ origin: hidden }), brand: "Realbrand", origin: null },
  { name: "both hidden", client_facing: facing({ brand: hidden, origin: hidden }), brand: null, origin: null },
];
const real = { brand_name_snapshot: "Realbrand", origin_snapshot: "Realland", supplier_name_snapshot: "Realsupplier" };
const group = { dedupeKey: "realsupplier", displayLabel: "Realsupplier" };

test("Order Confirmation values and Delivery Note text follow every state", () => {
  for (const state of states) {
    const shown = clientDocumentBrandOrigin({ ...real, client_facing: state.client_facing });
    assert.equal(shown.brand, state.brand, state.name);
    assert.equal(shown.origin, state.origin, state.name);
    assert.equal(shown.brandOrigin, [state.brand, state.origin].filter(Boolean).join(" / ") || null, state.name);
  }
});

test("Delivery Note heading is custom, neutral, or today's group label", () => {
  const heading = (client_facing: unknown) => clientDeliveryHeading({ ...real, client_facing }, group);
  const today = { vendorKey: "realsupplier", vendorLabel: "Realsupplier" };
  assert.deepEqual(heading(undefined), today);
  assert.deepEqual(heading(facing({ brand: custom("Shownbrand") })), { vendorKey: null, vendorLabel: "Shownbrand" });
  assert.deepEqual(heading(facing({ brand: hidden })), { vendorKey: null, vendorLabel: "Items" });
  // Only the country changed: the supplier heading stays.
  assert.deepEqual(heading(facing({ origin: custom("Shownland") })), today);
  assert.deepEqual(heading(facing({ origin: hidden })), today);
});

// The real pages and editors, fed by a fake loader.
const require = createRequire(import.meta.url);
const realDerived = require("@/lib/quotations/derived-document-data");

type Fixture = { supplier: string | null; brand: string | null; origin?: string; clientFacing?: unknown };
let items: Record<string, unknown>[] = [];
function setItems(fixtures: Fixture[]) {
  items = fixtures.map((fixture, index) => ({
    id: `item-${index}`, section_id: null, manual_serial: null, item_code_snapshot: `C${index}`, item_name_snapshot: `Chair ${index}`,
    brand_name_snapshot: fixture.brand, origin_snapshot: fixture.origin ?? "Realland", supplier_name_snapshot: fixture.supplier,
    specification_snapshot: "Spec", finish_selections_snapshot: null, model_snapshot: null, finish_snapshot: null, size_snapshot: null,
    is_optional: false, include_in_total: true, is_rate_only: false, qty: 1,
    source_component_data: { ...(fixture.clientFacing ? { client_facing: fixture.clientFacing } : {}), private_key: "Secretjson" },
  }));
}
const mocks = {
  "@/lib/auth": { requireActiveUser: async () => ({ id: "u" }) },
  "@/lib/quotations/derived-document-data": {
    ...realDerived,
    loadQuotationDerivedDocumentData: async () => ({
      client: null, project: null, sections: [], items, imageUrlByItemId: new Map(),
      companyProfile: { displayName: "Co", addressLine1: "", addressLine2: "", city: "", country: "", email: "", phone: "", website: "" },
      quotation: { id: "q", quotation_no: "QN-1", title: "T", quotation_date: null, payment_terms: null, delivery_terms: null },
    }),
  },
  "@/lib/quotations/delivery-note-settings-store": { loadDeliveryNoteSettings: async () => ({ success: true, hasStoredSettings: false }) },
  "@/lib/quotations/order-confirmation-settings-store": { loadOrderConfirmationSettings: async () => ({ success: true, hasStoredSettings: false }) },
};
for (const [name, exports] of Object.entries(mocks)) {
  const filename = require.resolve(name);
  require.cache[filename] = { id: filename, filename, loaded: true, exports } as never;
}
const { default: deliveryNotePage } = require("../../app/quotations/[id]/delivery-note/page");
const { default: orderConfirmationPage } = require("../../app/quotations/[id]/order-confirmation/page");

async function render(page: (props: unknown) => Promise<{ props: { data: { items: unknown[] } } }>) {
  const element = await page({ params: Promise.resolve({ id: "q" }), searchParams: Promise.resolve({ print: "1" }) });
  // The browser gets the override only, never the rest of the JSON column.
  assert.ok(!JSON.stringify(element.props.data.items).includes("Secretjson"));
  return renderToStaticMarkup(element as never);
}
const text = (html: string) => html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
const dividers = (html: string) => [...html.matchAll(/<tr><td colSpan="\d+"[^>]*>(.*?)<\/td><\/tr>/gi)].map((match) => match[1]);
const brandLines = (html: string) => [...text(html).matchAll(/Brand \/ Origin:\|[ |]*([^|]*)/g)].map((match) => match[1]);

test("Delivery Note without an override prints today's dividers and lines", async () => {
  setItems([
    { supplier: "Acme", brand: "One" }, { supplier: "Acme", brand: "Two" },
    { supplier: null, brand: "Three" }, { supplier: null, brand: null },
  ]);
  const html = await render(deliveryNotePage);
  assert.deepEqual(dividers(html), buildEffectiveDocumentGroups(items as never).map((entry) => entry.displayLabel));
  assert.deepEqual(dividers(html), ["Acme", "Three", "Unassigned Supplier"]);
  assert.deepEqual(brandLines(html), ["One / Realland", "Two / Realland", "Three / Realland", "Realland"]);
});

test("two groups sharing a label keep their own dividers when nothing is overridden", async () => {
  // A non-Latin name has no normalised form, so supplier and brand stay separate groups.
  setItems([{ supplier: "مثال", brand: null }, { supplier: null, brand: "مثال" }]);
  assert.deepEqual(dividers(await render(deliveryNotePage)), ["مثال", "مثال"]);
});

test("adjacent rows with the same client heading print one divider", async () => {
  const shown = facing({ brand: custom("Shownbrand") });
  setItems([
    { supplier: "Realsupplier", brand: "Realbrand", clientFacing: shown },
    { supplier: "Othersupplier", brand: "Otherbrand", clientFacing: shown },
    { supplier: "Thirdsupplier", brand: "Thirdbrand", clientFacing: facing({ brand: hidden }) },
    { supplier: "Fourthsupplier", brand: "Fourthbrand", clientFacing: facing({ brand: hidden }) },
    { supplier: "Fifthsupplier", brand: "Fifthbrand" },
  ]);
  const html = await render(deliveryNotePage);
  assert.deepEqual(dividers(html), ["Shownbrand", "Items", "Fifthsupplier"]);
  assert.doesNotMatch(text(html), /Realsupplier|Realbrand|Othersupplier|Otherbrand|Thirdsupplier|Thirdbrand|Fourth/);
});

test("Delivery Note shows nothing real under a brand override", async () => {
  for (const state of states.filter((entry) => entry.brand !== "Realbrand")) {
    setItems([{ supplier: "Realsupplier", brand: "Realbrand", clientFacing: state.client_facing }]);
    const html = await render(deliveryNotePage);
    assert.doesNotMatch(text(html), /Realbrand|Realsupplier/, state.name);
    assert.deepEqual(dividers(html), [state.brand ?? "Items"], state.name);
    const line = [state.brand, state.origin].filter(Boolean).join(" / ");
    assert.deepEqual(brandLines(html), line ? [line] : [], state.name);
  }
});

test("Order Confirmation prints the client values for every state", async () => {
  const value = (html: string, label: string) => text(html).match(new RegExp(`${label}:\\|[ |]*([^|]*)`))?.[1] ?? null;
  for (const state of states) {
    setItems([{ supplier: "Realsupplier", brand: "Realbrand", clientFacing: state.client_facing }]);
    const html = await render(orderConfirmationPage);
    assert.equal(value(html, "Brand"), state.brand, state.name);
    assert.equal(value(html, "Origin"), state.origin, state.name);
    assert.doesNotMatch(text(html), /Realsupplier/, state.name);
    if (state.brand !== "Realbrand") assert.doesNotMatch(text(html), /Realbrand/, state.name);
  }
});

test("procurement grouping ignores the override", () => {
  setItems([{ supplier: "Acme", brand: "One" }, { supplier: null, brand: "Three" }]);
  const plain = items;
  const overridden = plain.map((item) => ({ ...item, client_facing: facing({ brand: custom("Shownbrand"), origin: hidden }) }));
  const summary = (rows: Record<string, unknown>[]) => ({
    labels: rows.map((item) => realDerived.itemGroupLabel(item)),
    groups: buildEffectiveDocumentGroups(rows as never).map(({ dedupeKey, displayLabel, displayType, keys }) => ({ dedupeKey, displayLabel, displayType, keys })),
  });
  assert.deepEqual(summary(overridden), summary(plain));
  assert.deepEqual(summary(plain).labels.map((entry) => entry.label), ["Acme", "Three"]);
});
