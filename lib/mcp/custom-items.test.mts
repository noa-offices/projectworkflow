import assert from "node:assert/strict";
import test from "node:test";
import { checkCustomItems, cleanDiscount } from "./quote-picks";
import { isClaudeQuoteImage, planQuotationEdit, type EditLine } from "./quotation-edit";
import { pickFromRecipeState, historyDiscount } from "./client-history";
import { customRowFields, pickSectionPlacement, sectionEntryCount } from "../products/quote-picks-draft";

const Q = "11111111-2222-4333-8444-555555555555";

test("manual items get keys, the quotation's currency and clean discounts", () => {
  const checked = checkCustomItems([
    { title: "Office", custom: [{ name: "Local desk", qty: 4, unit_price: 950, specification: "Desk in melamine", discount: { type: "percent", value: 10 } }, { key: "custom-desk", name: "Side table", qty: 1, unit_price: 300, currency: "usd" }] },
    { title: "Pantry", custom: [{ name: "Bench", qty: 2, unit_price: 500 }] },
  ], "AED");
  assert.deepEqual(checked.problems, []);
  assert.deepEqual(checked.sections.map((items) => items.map((item) => [item.key, item.currency])), [[["custom-1", "AED"], ["custom-desk", "USD"]], [["custom-2", "AED"]]]);
  assert.deepEqual(checked.sections[0][0].discount, { type: "percent", value: 10 });
});

test("manual items with no name, a bad qty, a bad key or a bad discount are refused", () => {
  const checked = checkCustomItems([{ title: "Office", custom: [
    { name: " ", qty: 1, unit_price: 1 },
    { name: "Desk", qty: 0, unit_price: 1 },
    { name: "Shelf", qty: 1, unit_price: 1, key: "Bad Key" },
    { name: "Lamp", qty: 1, unit_price: 1, discount: { type: "percent", value: 120 } },
    { key: "custom-a", name: "A", qty: 1, unit_price: 1 }, { key: "custom-a", name: "B", qty: 1, unit_price: 1 },
  ] }], "AED");
  assert.equal(checked.problems.length, 5);
  assert.equal(cleanDiscount({ type: "amount", value: 0 }), undefined);
  assert.deepEqual(cleanDiscount({ type: "amount", value: 12.345 }), { type: "amount", value: 12.35 });
});

test("a manual row is filled by the app's own row save; another currency goes in at 0 with no discount", () => {
  const item = { key: "custom-1", name: "Local desk", qty: 4, unit_price: 950, currency: "AED", size: "160x80", discount: { type: "percent" as const, value: 10 } };
  const same = customRowFields(item, "aed");
  assert.equal(same.currencyMismatch, false);
  assert.deepEqual(Object.fromEntries(same.fields), { item_name_snapshot: "Local desk", item_code_snapshot: "", specification_snapshot: "", size_snapshot: "160x80", unit_label: "Pc", qty: "4", unit_price: "950", discount_type: "percent", discount_value: "10" });
  const other = customRowFields({ ...item, currency: "USD" }, "AED");
  assert.equal(other.currencyMismatch, true);
  assert.equal(Object.fromEntries(other.fields).unit_price, "0");
  assert.equal(Object.fromEntries(other.fields).discount_value, "0");
});

test("a main section with only manual items is added as a section of its own", () => {
  const section = { kind: "main", items: [], custom: [{}], history: [{}] };
  assert.equal(sectionEntryCount(section), 2);
  assert.equal(pickSectionPlacement(section), "standalone");
  assert.equal(pickSectionPlacement({ kind: "main", items: [] }), "main");
});

test("a saved configuration comes back as the same pick ids; what can't be carried is named", () => {
  const { pick, not_carried } = pickFromRecipeState({
    templateId: "t1", variantRowId: "v1", categoryRowId: "c1", fabricCategory: "grade-b", modularQuantities: { m1: 1, m2: 0 }, pricingAccessoryQuantities: { a1: 2 },
    finishes: [{ product_template_material_group_id: "l1", brand_material_id: "m9", source_scope: "linked" }, { finish_name: "hand typed" }],
    linkedSelections: { "lk:lk-default": { variantRowId: "s1", quantity: 2, accessoryQuantities: { b1: 2 } }, "lk:linked-instance-2": { quantity: 1, accessoryQuantities: { b1: 1 } } },
    componentOptionSelections: { o1: "x" }, specificationEdited: true, editedSpecification: "typed text",
  });
  assert.deepEqual(pick, {
    template_id: "t1", variant_row_id: "v1", category_row_id: "c1", price_column: "grade-b", modular_quantities: { m1: 1 }, accessory_quantities: { a1: 2 },
    linked: [{ link_id: "lk", qty: 3, variant_row_id: "s1", accessory_quantities: { b1: 3 } }],
    finishes: [{ link_id: "l1", material_id: "m9" }],
  });
  assert.deepEqual(not_carried.sort(), ["component options", "finishes not from the product's linked groups", "hand-edited specification"]);
});

test("the old discount is read only when it is complete", () => {
  assert.deepEqual(historyDiscount({ list_unit_price: 1000, discount_type: "percent", discount_value: 15 }), { type: "percent", value: 15 });
  assert.equal(historyDiscount({ list_unit_price: null, discount_type: "percent", discount_value: 15 }), null);
  assert.equal(historyDiscount({ list_unit_price: 1000, discount_type: null, discount_value: null }), null);
});

const quotation = { id: Q, quotation_no: "QN-1", status: "sent_to_client", currency: "AED", layout_settings: {}, workspace_version: "v1", vat_percent: 5, overall_discount_type: "none", overall_discount_value: 0, subtotal: 100, discount_total: 0, vat_amount: 5, grand_total: 105 };
const line = (id: string): EditLine => ({ id, is_active: true, section_id: "s1", sort_order: 3, parent_item_id: null, item_type: "product", qty: 1, unit_price: 100, discount_type: "amount", discount_value: 0, net_price: 100, net_total: 100, is_optional: false, include_in_total: true, is_rate_only: false, line_style: "normal", item_name_snapshot: id } as EditLine);
const sections = [{ id: "s1", section_title: "Office" }];
const image = `quote-images:quotation-items/${Q}/claude-a1b2c3d4e5f6/1766800000000-image.webp`;

test("add_custom adds an ordinary manual row at the end of the section, priced with the discount", () => {
  const plan = planQuotationEdit(quotation, [line("a")], sections, [{ type: "add_custom", section_id: "s1", name: "Local desk", specification: "Desk 160x80", size: "W1600 x D800", qty: 4, unit_price: 1000, discount: { type: "percent", value: 10 }, image }]);
  assert.equal(plan.ops.length, 1);
  const fields = plan.ops[0].fields as Record<string, unknown>;
  assert.equal(plan.ops[0].op, "add_line");
  assert.equal(fields.item_type, "custom");
  assert.equal(fields.source_template_id, null);
  assert.equal(fields.sort_order, 4);
  assert.equal(fields.net_price, 900);
  assert.equal(fields.net_total, 3600);
  assert.equal(fields.proposed_image_url_snapshot, image);
  assert.equal(fields.internal_cost, 0);
  assert.equal(plan.totalsAfter.subtotal, 4100);
  assert.equal(plan.results[0].change, "add_custom");
});

test("add_custom refuses an image outside Claude's folder of this quotation", () => {
  assert.throws(() => planQuotationEdit(quotation, [line("a")], sections, [{ type: "add_custom", section_id: "s1", name: "Desk", qty: 1, unit_price: 1, image: `quote-images:quotation-items/${Q}/row-1/1-image.webp` }]), /image reference/);
  assert.equal(isClaudeQuoteImage(image, Q), true);
  assert.equal(isClaudeQuoteImage(image.replace(Q, "99999999-2222-4333-8444-555555555555"), Q), false);
  assert.equal(isClaudeQuoteImage("product-images:x/y/z", Q), false);
});

test("a client-history item keeps a placeholder for its picture so the preview id is stable", () => {
  const change = { type: "add_custom" as const, section_id: "s1", name: "Old desk", qty: 2, unit_price: 500, copy_picture_from: "quote-images:quotation-items/x/y/z.webp" };
  const one = planQuotationEdit(quotation, [line("a")], sections, [change]);
  assert.equal((one.ops[0].fields as Record<string, unknown>).proposed_image_url_snapshot, "copy:quote-images:quotation-items/x/y/z.webp");
  assert.equal(one.results[0].change, "add_from_history");
  assert.equal(planQuotationEdit(quotation, [line("a")], sections, [change]).previewId, one.previewId);
});
