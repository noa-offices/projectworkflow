import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { buildMockPresentationPreviewData } from "./mock-presentation-data";
import { exportQuotationPresentationPptx } from "./presentation-pptx";

test("option labels follow the quotation reference on the document screens and exports", async (t) => {
  const require = createRequire(import.meta.url);
  const fixture = buildMockPresentationPreviewData({ layout: "single", scale: "default", finishes: "on" });
  const root = "QN-0007-001";
  const option = { quotation_no: root + "-OPT2", option_no: 2, is_active: true };
  let quotation = { ...fixture.quotation, project_id: null, quotation_no: root, layout_settings: {}, option_no: 1 };
  let siblings: (typeof option)[] = [];
  const client = {
    from(table: string) {
      const rows: Record<string, unknown> = {
        quotations: quotation, clients: fixture.client, projects: null,
        quotation_sections: fixture.sections, quotation_items: [], product_template_material_groups: [],
        quotation_presentations: { settings_json: { ...fixture.initialSettings, pageVisibility: { ...fixture.initialSettings.pageVisibility, cover: true } } },
      };
      assert.ok(Object.hasOwn(rows, table));
      return {
        select() { return this; }, eq() { return this; }, ilike() { return this; },
        then(resolve: (result: { data: typeof siblings }) => void) { resolve({ data: siblings }); },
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
    const key = require.resolve(id);
    const previous = require.cache[key];
    require.cache[key] = { loaded: true, exports } as NodeModule;
    t.after(() => { if (previous) require.cache[key] = previous; else delete require.cache[key]; });
  }

  const specificationPage = require("../../app/quotations/[id]/specification/page").default;
  const presentationPage = require("../../app/quotations/[id]/presentation/page").default;
  const { loadQuotationPresentationData } = require("./presentation-document");
  for (const [number, expected] of [[root, null], [root, "Option 1"], [option.quotation_no, "Option 2"]] as const) {
    quotation = { ...quotation, quotation_no: number, option_no: number === root ? 1 : 2 };
    siblings = expected ? [option] : [];
    const outputs = [];
    for (const print of [undefined, "1"]) {
      const props = { params: Promise.resolve({ id: "fixture" }), searchParams: Promise.resolve({ print }) };
      const specificationHtml = renderToStaticMarkup(await specificationPage(props));
      const referenceHeader = specificationHtml.match(/<dl class="spec-client-reference[^"]*"[^>]*>[\s\S]*?<\/dl>/);
      assert.ok(referenceHeader, "Specification reference header");
      outputs.push(referenceHeader[0]);
      outputs.push(renderToStaticMarkup(await presentationPage(props)));
    }
    const pptx = await exportQuotationPresentationPptx(await loadQuotationPresentationData("fixture"));
    const zip = await JSZip.loadAsync(pptx.content);
    outputs.push((await Promise.all(zip.file(/^ppt\/slides\/slide\d+\.xml$/).map((slide) => slide.async("string")))).join(""));
    const names = ["Specification screen", "Presentation screen", "Specification print", "Presentation print", "PPTX"];
    for (const [index, output] of outputs.entries()) {
      const reference = expected ? number + " · " + expected : number;
      assert.ok(output.includes(reference), `${names[index]} must show ${reference}. Found: ${output.match(/QN-0007-001[^<]{0,40}/g)?.slice(0, 4)}`);
      if (!expected) assert.doesNotMatch(output, /QN-0007-001 · Option/);
    }
  }
});
