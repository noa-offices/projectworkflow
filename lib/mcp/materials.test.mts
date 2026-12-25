import assert from "node:assert/strict";
import test from "node:test";
import { duplicateOf, materialDraftLink, parseMaterialBatchPayload } from "./materials";

const row = (code: string | null, name: string, active = true) => ({ id: name, material_code: code, material_name: name, material_category: null, material_collection: null, is_active: active });

test("a material already in the group is found by code, or by name when it has no code", () => {
  const existing = [row("02", "Fontaine"), row(null, "Sand"), row("09", "Old", false)];
  assert.equal(duplicateOf({ key: "a", code: "02", name: "Something else" }, existing)?.id, "Fontaine");
  assert.equal(duplicateOf({ key: "b", name: "sand " }, existing)?.id, "Sand");
  assert.equal(duplicateOf({ key: "c", code: "03", name: "Fontaine" }, existing), null, "a different code is a new material");
  assert.equal(duplicateOf({ key: "d", code: "09", name: "Old" }, existing), null, "a switched-off material does not count");
});

test("a material draft needs a brand, one group and keyed materials", () => {
  assert.equal(parseMaterialBatchPayload({ brand_id: "b", materials: [{ key: "a", name: "A" }] }), null, "no group");
  assert.ok(parseMaterialBatchPayload({ brand_id: "b", group_id: "g", materials: [{ key: "a", name: "A" }] }));
  assert.ok(parseMaterialBatchPayload({ brand_id: "b", new_group_name: "Fabric Finishes", materials: [] }));
  assert.equal(parseMaterialBatchPayload({ brand_id: "b", group_id: "g", materials: [{ name: "A" }] }), null);
  assert.equal(materialDraftLink("abc"), "https://erp.noaoffices.com/products/materials/claude/abc");
});
