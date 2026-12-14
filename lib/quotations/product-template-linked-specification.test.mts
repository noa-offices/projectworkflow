import assert from "node:assert/strict";
import test from "node:test";
import { buildCompanyStyleProductSpecification, type ProductSpecificationLinkedProductInput } from "./product-template-snapshot.js";

function buildSpecification(linkedProduct: ProductSpecificationLinkedProductInput) {
  return buildCompanyStyleProductSpecification({
    accessorySnapshots: [],
    linkedProductSnapshots: [linkedProduct],
    selectedOptionSnapshots: [],
    template: { default_specification: "Executive desk." },
  });
}

const monitorArm = {
  append_to_specification: true,
  label: "Single monitor arm",
  specification: "Single monitor arm with desktop clamp.",
};

test("a linked product with zero quantity is omitted from the specification", () => {
  assert.equal(buildSpecification({ ...monitorArm, qty: 0 }), "Executive desk.");
});

test("a linked product with quantity one is included in the specification", () => {
  assert.match(buildSpecification({ ...monitorArm, qty: 1 }) ?? "", /single monitor arm with desktop clamp/i);
});

test("a linked product with no quantity retains its specification text", () => {
  assert.match(buildSpecification(monitorArm) ?? "", /single monitor arm with desktop clamp/i);
});

test("the screen phrase is omitted at zero quantity and included at quantity one", () => {
  const screen = { append_to_specification: true, label: "Side Screen", selected_category: "Fabric" };
  assert.equal(buildSpecification({ ...screen, qty: 0 }), "Executive desk.");
  assert.match(buildSpecification({ ...screen, qty: 1 }) ?? "", /front fabric screen/i);
});
