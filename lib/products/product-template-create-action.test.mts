import assert from "node:assert/strict";
import test, { mock } from "node:test";

const duplicateIndex = "product_templates_brand_category_name_unique_idx";
const duplicateError = {
  code: "23505",
  message: `duplicate key value violates unique constraint "${duplicateIndex}"`,
};
const duplicateMessage = "A template named 'Studio Desk' already exists for this brand and category. Change the name or the sub category, or open the existing template to edit it.";
const saved = { id: "template-id", brand_id: "brand-id", template_name: "Studio Desk" };
const writes: Record<string, unknown>[] = [];
const revalidated: string[] = [];
let insertError: { code: string; message: string } | null;

class Redirect extends Error {}

mock.module("next/navigation", { namedExports: { redirect: (path: string) => { throw new Redirect(path); } } });
mock.module("next/cache", { namedExports: { revalidatePath: (path: string) => revalidated.push(path) } });
mock.module("@/lib/auth", { namedExports: {
  requireProductLibraryManager: async () => ({ user: { id: "user-id" }, displayName: "Test User" }),
} });
mock.module("@/lib/audit-log", { namedExports: { createAuditLog: async () => {} } });
mock.module("@/lib/products/template-picture-cleanup.server", { namedExports: {} });
mock.module("@/app/products/templates/staged-reference-files.server", { namedExports: {} });
mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => ({
  from(table: string) {
    if (table === "product_categories") {
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) };
    }
    assert.equal(table, "product_templates");
    return { insert(payload: Record<string, unknown>) {
      writes.push(payload);
      return { select: () => ({ single: async () => ({ data: insertError ? null : saved, error: insertError }) }) };
    } };
  },
}) } });

const { createProductTemplate } = await import("../../app/products/templates/actions");

function createForm() {
  const form = new FormData();
  form.set("brand_id", saved.brand_id);
  form.set("template_name", saved.template_name);
  form.set("currency", "AED");
  form.set("description", "Imported specification");
  form.set("proposed_image_url_1", "products/studio-desk.png");
  form.set("return_to", "/products/manage?addTemplate=1&panelBrand=brand-id");
  return form;
}

test.beforeEach(() => {
  insertError = null;
  writes.length = 0;
  revalidated.length = 0;
});

test("the duplicate name index returns a friendly error without redirecting", async () => {
  insertError = duplicateError;
  assert.deepEqual(await createProductTemplate(createForm()), { ok: false, message: duplicateMessage });
  assert.deepEqual(revalidated, []);
});

test("other insert errors retain the existing error message without redirecting", async () => {
  for (const error of [
    { code: "23505", message: 'duplicate key value violates unique constraint "other_index"' },
    { code: "42501", message: duplicateError.message },
  ]) {
    insertError = error;
    assert.deepEqual(await createProductTemplate(createForm()), {
      ok: false,
      message: `Product template could not be saved: ${error.code} - ${error.message}`,
    });
  }
  assert.deepEqual(revalidated, []);
});

test("name and category validation errors return without redirecting or inserting", async () => {
  const missingName = createForm();
  missingName.delete("template_name");
  assert.deepEqual(await createProductTemplate(missingName), {
    ok: false, message: "Brand and item name/template name are required.",
  });
  const invalidCategory = createForm();
  invalidCategory.set("main_category_id", "invalid-category");
  assert.deepEqual(await createProductTemplate(invalidCategory), {
    ok: false, message: "Selected category does not belong to this brand.",
  });
  assert.deepEqual(writes, []);
});

test("successful create still saves the payload and redirects to the created template's materials", async () => {
  await assert.rejects(createProductTemplate(createForm()), (error) => {
    assert.ok(error instanceof Redirect);
    const target = new URL(error.message, "http://local.test");
    assert.equal(target.pathname, "/products/manage");
    assert.deepEqual(Object.fromEntries(target.searchParams), {
      panelBrand: "brand-id",
      template: saved.id,
      editTemplate: saved.id,
      message: "Product template created. Add material groups below.",
    });
    assert.equal(target.hash, `#template-${saved.id}-materials`);
    return true;
  });
  assert.equal(writes.length, 1);
  const expectedFields = {
    created_by: "user-id",
    brand_id: saved.brand_id,
    template_name: saved.template_name,
    description: "Imported specification",
    default_image_url: "products/studio-desk.png",
    proposed_image_url_1: "products/studio-desk.png",
  };
  for (const [field, value] of Object.entries(expectedFields)) {
    assert.equal(writes[0][field], value, field);
  }
  assert.deepEqual(revalidated, ["/products/templates"]);
});
