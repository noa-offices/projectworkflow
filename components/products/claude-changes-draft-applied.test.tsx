import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("server-only", { namedExports: {} });
mock.module("next/navigation", { namedExports: { useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/products/manage", useSearchParams: () => new URLSearchParams() } });

const template = { id: "71513d31-9773-43e4-b0e1-be220c4d76f1", template_name: "Universal Cabinets", currency: "EUR", default_unit_price: 0, variant_pricing: [], accessory_pricing: [] } as never;
const changes = [{ op: "set_applicability", group_id: "top37", rules: [] }] as never;

async function form(mcpDraft: Record<string, unknown>) {
  const { ProductTemplateForm } = await import("./product-template-form");
  return renderToStaticMarkup(<ProductTemplateForm brands={[]} categories={[]} mode="update" template={template} mcpDraft={mcpDraft as never} />);
}

test("a Claude changes draft is not sent for marking applied before Use ticked, and the form says so", async () => {
  const html = await form({ id: "da8a739a-84ee-44aa-b650-f31c3b4ee996", title: "Universal Cabinets changes", json: "", kind: "template_update", changes, images: [{ rowId: "c800", url: "https://x.test/a.png" }], productPhotos: [] });
  assert.equal(html.includes('name="mcp_draft_id"'), false);
  assert.match(html, /Changes from Claude are waiting: 1 change, 1 row photo\./);
  assert.match(html, /Saving before Use ticked keeps nothing and leaves the draft open\./);
});

test("a JSON template update draft keeps its draft id on the form, as before", async () => {
  const html = await form({ id: "da8a739a-84ee-44aa-b650-f31c3b4ee996", title: "Universal Cabinets update", json: "{}", kind: "template_update" });
  assert.match(html, /name="mcp_draft_id" value="da8a739a-84ee-44aa-b650-f31c3b4ee996"/);
  assert.equal(html.includes("Changes from Claude are waiting"), false);
});
