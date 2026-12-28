import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("Image 1 is labelled as the main product photo, with a hint that supplied photos go there", () => {
  const source = readFileSync("components/products/template-image-galleries.tsx", "utf8");
  assert.match(source, /index === 0 \? MAIN_PRODUCT_PHOTO_LABEL/);
  assert.match(source, /MAIN_PRODUCT_PHOTO_LABEL = "Image 1 · Main product photo"/);
  assert.match(source, /Row and accessory pictures are price list diagrams/);
});

test("Smart Setup row pictures are labelled as price list row diagrams", () => {
  const source = readFileSync("components/products/smart-product-json-import.tsx", "utf8");
  assert.equal(source.match(/>Row diagram<\/th>/g)?.length, 3);
  assert.equal(source.match(/>Image<\/th>/g), null);
});

test("Claude is told that supplied photos are for the main image only", () => {
  const source = readFileSync("lib/mcp/tools.ts", "utf8");
  assert.match(source, /Photos the person supplies in chat go only to @product-N/);
  assert.match(source, /use its row id with the diagram cropped from the price list, never a supplied photo/);
});
