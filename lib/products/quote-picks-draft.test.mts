import assert from "node:assert/strict";
import test from "node:test";
import { addProductFormFields, groupOfRow, parseQuotePicksPayload, quotePicksSummary, redirectMessage } from "./quote-picks-draft";

test("a pick becomes the fields of the app's add product form", () => {
  const fields = addProductFormFields({ template_id: "t1", name: "Chair", qty: 4, category_row_id: "r1", price_column: "grade-a", accessory_quantities: { a1: 2, a2: 0 } },
    { quotationId: "q1", sectionId: "s1", categoryGroupId: "g1", defaultComponentIds: ["c1"] });
  assert.deepEqual(fields, [["quotation_id", "q1"], ["section_id", "s1"], ["template_id", "t1"], ["category_pricing_row_id", "r1"], ["category_pricing_group_id", "g1"], ["category_pricing_category", "grade-a"], ["accessory_pricing_qty", "a1:2"], ["selected_component_id", "c1"]]);
});

test("helpers read groups, payloads and redirect messages", () => {
  assert.equal(groupOfRow([{ id: "g1", items: [{ id: "r1" }] }], "r1"), "g1");
  assert.equal(groupOfRow([{ id: "g1", items: [] }], "r1"), null);
  assert.equal(parseQuotePicksPayload({ title: "T", sections: [{ title: "A", items: [] }] })?.title, "T");
  assert.equal(parseQuotePicksPayload({ title: "T" }), null);
  assert.deepEqual(redirectMessage({ digest: "NEXT_REDIRECT;replace;/quotations/q1?message=Product%20added%20to%20quotation.;307;" }), { url: "/quotations/q1?message=Product%20added%20to%20quotation.", message: "Product added to quotation." });
  assert.equal(redirectMessage(new Error("x")), null);
});

test("a build of parts sends each part with its group", () => {
  const fields = addProductFormFields({ template_id: "t1", name: "Bench", qty: 1, modular_quantities: { s1: 1, i1: 2, x: 0 } },
    { quotationId: "q1", sectionId: "s1", modularGroupOf: (id) => (id === "s1" || id === "i1" ? "g1" : null), defaultComponentIds: [] });
  assert.deepEqual(fields.filter(([key]) => key === "modular_item_selection"), [["modular_item_selection", "g1:s1:1"], ["modular_item_selection", "g1:i1:2"]]);
});

test("linked products go into the same line", () => {
  const fields = addProductFormFields({ template_id: "t1", name: "Bench", qty: 1, linked: [{ link_id: "l1", qty: 6, category_row_id: "r1", price_column: "cat-b" }] },
    { quotationId: "q1", sectionId: "s1", defaultComponentIds: [] });
  const linked = fields.filter(([key]) => key === "linked_product_selection").map(([, value]) => JSON.parse(value));
  assert.deepEqual(linked, [{ linkId: "l1", instanceId: "l1-default", qty: 6, categoryRowId: "r1", category: "cat-b", variantRowId: "", label: "" }]);
});

test("the builder notice says how many were added and what to add by hand", () => {
  assert.equal(quotePicksSummary({ added: 5, problems: [] }, []), "Claude's picks: 5 products added.");
  assert.equal(quotePicksSummary({ added: 1, problems: [{ name: "Juno", reason: "Could not be added." }] }, ["Pedestal × 6"]), "Claude's picks: 1 product added. Add by hand: Juno (Could not be added.); Pedestal × 6.");
});
