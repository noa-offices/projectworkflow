import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";

import { withClientFacing, type ClientFacing } from "./client-facing-brand";
import { clientBrandOriginDisplay, clientBrandOriginLine, specificationBrandTexts } from "./client-facing-columns";
import { buildMockPresentationPreviewData } from "./mock-presentation-data";

const custom = (value: string) => ({ mode: "custom", value }) as const;
const hidden = { mode: "hidden" } as const;
const facing = (patch: Partial<ClientFacing>) => withClientFacing({}, patch).client_facing;

const real = { brand_name_snapshot: "Realbrand", origin_snapshot: "Realland", supplier_name_snapshot: "Realsupplier Trading" };

// Every state with what the client may see of brand, country and supplier.
const states = [
  { name: "original", client_facing: undefined, brand: "Realbrand", origin: "Realland", supplier: "Realsupplier Trading" },
  { name: "custom brand", client_facing: facing({ brand: custom("Shownbrand") }), brand: "Shownbrand", origin: "Realland", supplier: null },
  { name: "hidden brand", client_facing: facing({ brand: hidden }), brand: null, origin: "Realland", supplier: null },
  { name: "custom country", client_facing: facing({ origin: custom("Shownland") }), brand: "Realbrand", origin: "Shownland", supplier: "Realsupplier Trading" },
  { name: "hidden country", client_facing: facing({ origin: hidden }), brand: "Realbrand", origin: null, supplier: "Realsupplier Trading" },
  { name: "both hidden", client_facing: facing({ brand: hidden, origin: hidden }), brand: null, origin: null, supplier: null },
];
const row = (client_facing: unknown) => ({ ...real, category_name_snapshot: "Desks", client_facing });
const joined = (...values: (string | null)[]) => values.filter(Boolean).join(" - ");

test("the shared display follows every state and the supplier rule", () => {
  for (const state of states) {
    const shown = clientBrandOriginDisplay(row(state.client_facing));
    assert.deepEqual([shown.brand, shown.origin, shown.supplier], [state.brand, state.origin, state.supplier], state.name);
    assert.equal(clientBrandOriginLine(row(state.client_facing), { brand: true, origin: true }), joined(state.brand, state.origin), state.name);
    assert.equal(clientBrandOriginLine(row(state.client_facing), { brand: false, origin: true }), joined(state.origin), state.name);
    assert.equal(clientBrandOriginLine(row(state.client_facing), { brand: true, origin: false }), joined(state.brand), state.name);
  }
});

const allOn = { showBrand: true, showCategory: true, showOriginSupplier: true };

test("specification sidebar and eyebrow follow every state", () => {
  for (const state of states) {
    const originSupplier = [joined(state.brand, state.origin), state.supplier ? `Supplier: ${state.supplier}` : null].filter(Boolean).join("\n");
    assert.deepEqual(
      specificationBrandTexts(row(state.client_facing), allOn),
      { brand: state.brand, originSupplier, eyebrow: state.brand ?? "Desks" },
      state.name,
    );
  }
});

test("specification visibility switches still hide the fields", () => {
  assert.deepEqual(specificationBrandTexts(row(undefined), { showBrand: false, showCategory: false, showOriginSupplier: false }), {
    brand: null, originSupplier: "", eyebrow: "Product",
  });
});

// The real pages and export, fed by a fake database.
const require = createRequire(import.meta.url);
const fixture = buildMockPresentationPreviewData({ layout: "single", scale: "default", finishes: "on" });
const quotation = { ...fixture.quotation, project_id: null, quotation_no: "QN-0007-001", layout_settings: {}, option_no: 1 };
let items: unknown[] = [];
const client = {
  from(table: string) {
    const rows: Record<string, unknown> = {
      quotations: quotation, clients: fixture.client, projects: null,
      quotation_sections: fixture.sections, quotation_items: items, product_template_material_groups: [],
      quotation_presentations: { settings_json: fixture.initialSettings },
    };
    assert.ok(Object.hasOwn(rows, table), table);
    return {
      select() { return this; }, eq() { return this; }, ilike() { return this; },
      then(resolve: (result: { data: unknown[] }) => void) { resolve({ data: [] }); },
      order() { return this; }, single() { return { data: rows[table] }; },
      maybeSingle() { return { data: rows[table] }; }, returns() { return { data: rows[table] }; },
    };
  },
};
for (const [id, exports] of [
  ["@/lib/auth", { requireActiveUser: async () => ({ profile: {} }) }],
  ["@/lib/company-profile", { ...require("@/lib/company-profile"), getCompanyProfile: async () => ({ ...fixture.companyProfile, logoUrl: null, logoPath: null }) }],
  ["@/lib/supabase/server", { createClient: async () => client }],
  ["@/app/quotations/actions", { updateSpecificationSettings: assert.fail }],
  ["../../components/quotations/presentation-fonts", { presentationSans: { variable: "" }, presentationSerif: { variable: "" } }],
] as const) {
  require.cache[require.resolve(id)] = { loaded: true, exports } as NodeModule;
}

const screen = require("../../components/quotations/quotation-presentation");
const pptxModule = require("./presentation-pptx");
const specificationPage = require("../../app/quotations/[id]/specification/page").default;
const presentationPage = require("../../app/quotations/[id]/presentation/page").default;
const { loadQuotationPresentationData } = require("./presentation-document");

const on = { code: false, model: false, brand: true, origin: true, dimensions: false };

test("presentation and PowerPoint details and summary follow every state and the switches", () => {
  for (const state of states) {
    const expected = [state.brand && ["Brand", state.brand], state.origin && ["Origin", state.origin]].filter(Boolean);
    for (const detailRows of [screen.detailRows, pptxModule.detailRows]) {
      const rows = detailRows(row(state.client_facing), on) as { label: string; value: string }[];
      assert.deepEqual(rows.map(({ label, value }) => [label, value]), expected, state.name);
      assert.deepEqual(detailRows(row(state.client_facing), { ...on, brand: false, origin: false }), [], state.name);
    }
    assert.equal(screen.productSummary(row(state.client_facing), null, on), joined(state.brand, state.origin) || "Desks", state.name);
    assert.equal(screen.productSummary(row(state.client_facing), null, { ...on, brand: false, origin: false }), "Desks", state.name);
  }
});

/** The text of the client pages only; the staff panels before them keep the real values. */
async function clientOutputs(client_facing: unknown) {
  items = fixture.items.map((item) => ({ ...item, ...real, client_facing }));
  const outputs: Record<string, string> = {};
  for (const [label, print] of [["screen", undefined], ["print", "1"]] as const) {
    const props = { params: Promise.resolve({ id: "fixture" }), searchParams: Promise.resolve({ print }) };
    const sheets = renderToStaticMarkup(await specificationPage(props)).match(/<section data-spec-item-id[\s\S]*?<\/section>/g);
    assert.ok(sheets?.length, "specification sheets");
    outputs[`Specification ${label}`] = sheets.join("");
    const presentation = renderToStaticMarkup(await presentationPage(props));
    const firstSlide = presentation.indexOf('data-presentation-slide="true"');
    assert.ok(firstSlide > 0, "presentation slides");
    outputs[`Presentation ${label}`] = presentation.slice(firstSlide);
  }
  const pptx = await pptxModule.exportQuotationPresentationPptx(await loadQuotationPresentationData("fixture"));
  const zip = await JSZip.loadAsync(pptx.content);
  outputs.PowerPoint = (await Promise.all(zip.file(/^ppt\/slides\/slide\d+\.xml$/).map((slide) => slide.async("string")))).join("");
  return outputs;
}

test("every output shows the real values when there is no override", async () => {
  for (const [name, output] of Object.entries(await clientOutputs(undefined))) {
    assert.match(output, /Realbrand/, name);
    assert.match(output, /Realland/, name);
  }
});

test("no output leaks the real brand or supplier when the brand is changed or hidden", async () => {
  for (const brand of [custom("Shownbrand"), hidden]) {
    for (const [name, output] of Object.entries(await clientOutputs(facing({ brand, origin: custom("Shownland") })))) {
      assert.doesNotMatch(output, /realbrand|realsupplier|realland/i, `${brand.mode} ${name}`);
      assert.match(output, /Shownland/, `${brand.mode} ${name}`);
      if (brand.mode === "custom") assert.match(output, /Shownbrand/, name);
    }
  }
});

test("the presentation loader selects only the override", async () => {
  const { readFileSync } = await import("node:fs");
  for (const path of ["lib/quotations/presentation-document.ts", "app/quotations/[id]/specification/page.tsx"]) {
    assert.ok(readFileSync(path, "utf8").includes("client_facing:source_component_data->client_facing"), path);
  }
});
