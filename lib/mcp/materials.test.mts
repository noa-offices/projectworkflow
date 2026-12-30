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

// A fake Supabase client for saveMaterialBatchDraft: rows by table, filtered by .eq(); every rpc call is recorded.
type Row = Record<string, unknown>;
function fakeClient(tables: Record<string, Row[]>) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const from = (table: string) => {
    let rows = tables[table] ?? [];
    const query = {
      select: () => query,
      eq: (column: string, value: unknown) => { rows = rows.filter((row) => row[column] === value); return query; },
      ilike: (column: string, value: string) => { rows = rows.filter((row) => String(row[column]).toLowerCase() === value.toLowerCase()); return query; },
      limit: async () => ({ data: rows, error: null }),
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    };
    return query;
  };
  return { calls, from, rpc: async (name: string, args: Record<string, unknown>) => { calls.push({ name, args }); return { data: "draft-1", error: null }; } } as never as import("@supabase/supabase-js").SupabaseClient & { calls: typeof calls };
}

test("a draft for an existing group saves with the group in the payload and no target record", async () => {
  const { saveMaterialBatchDraft } = await import("./materials");
  const client = fakeClient({
    brands: [{ id: "brand-1", name: "LAS MOBILI" }],
    brand_material_groups: [{ id: "group-1", brand_id: "brand-1", group_name: "Leather Finishes", description: null, is_active: true }],
    brand_materials: [{ id: "m1", material_group_id: "group-1", material_code: "501", material_name: "White", material_category: null, material_collection: null, is_active: true }],
  });
  const result = await saveMaterialBatchDraft(client, { brand_id: "brand-1", group_id: "group-1", materials: [{ key: "a", code: "501", name: "White" }, { key: "b", code: "502", name: "Ivory" }] });
  assert.equal(result.saved, true);
  assert.equal(client.calls.length, 1);
  const args = client.calls[0].args;
  assert.equal(args.p_kind, "material_batch");
  assert.equal(args.p_target_record_id, null, "target_record_id points at products, so a group id must not go there");
  const payload = args.p_payload as { group_id?: string; new_group_name?: string; materials: Array<{ key: string }> };
  assert.equal(payload.group_id, "group-1");
  assert.equal(payload.new_group_name, undefined);
  assert.deepEqual(payload.materials.map((item) => item.key), ["b"], "the material already in the group is skipped");
});

test("a draft for a new group also saves without a target record", async () => {
  const { saveMaterialBatchDraft } = await import("./materials");
  const client = fakeClient({ brands: [{ id: "brand-1", name: "LAS MOBILI" }], brand_material_groups: [], brand_materials: [] });
  const result = await saveMaterialBatchDraft(client, { brand_id: "brand-1", new_group_name: "Eco-Leather Finishes", materials: [{ key: "a", name: "Black" }] });
  assert.equal(result.saved, true);
  assert.equal(client.calls[0].args.p_target_record_id, null);
});

test("materials added from a Claude draft are saved as confirmed", async () => {
  const { MATERIAL_DRAFT_REVIEW_STATUS } = await import("./materials");
  assert.equal(MATERIAL_DRAFT_REVIEW_STATUS, "confirmed");
});
