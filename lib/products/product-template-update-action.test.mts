import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { SAVE_REQUEST_FAILED_MESSAGE } from "./staged-image-upload.js";

const template = { id: "template-id", brand_id: "brand-id", template_name: "Original Desk", image_settings: {} };
const version = "9007199254740993";
const duplicateError = {
  code: "23505",
  message: 'duplicate key value violates unique constraint "product_templates_brand_category_name_unique_idx"',
};
type DatabaseError = { code: string; message: string };
let loadError: DatabaseError | null;
let updateError: DatabaseError | null;
let missingTemplate: boolean;
let staleVersion: boolean;
let requestFails: boolean;
const filters: [string, string][] = [];
const writes: Record<string, unknown>[] = [];
const revalidated: string[] = [];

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
    if (requestFails && table === "product_templates") throw new Error("Connection interrupted");
    if (table === "product_categories") {
      return { select: () => ({
        eq: (_column: string, id: string) => ({
          maybeSingle: async () => ({ data: id === "main-id" ? { id, brand_id: template.brand_id, parent_id: null } : null }),
        }),
        in: async () => ({ data: [], error: { message: "Category lookup failed" } }),
      }) };
    }
    if (["product_template_group_references", "product_template_row_references", "product_template_subgroup_references"].includes(table)) {
      return { select: () => ({ eq: () => ({ returns: async () => ({ data: [] }) }) }) };
    }
    assert.equal(table, "product_templates");
    return {
      select: () => ({ eq: () => ({
        maybeSingle: async () => ({ data: loadError || missingTemplate ? null : template, error: loadError }),
      }) }),
      update(payload: Record<string, unknown>) {
        writes.push(payload);
        const query = {
          eq: (column: string, value: string) => { filters.push([column, value]); return query; },
          select: () => query,
          maybeSingle: async () => ({
            data: updateError || staleVersion ? null : { id: template.id },
            error: updateError,
          }),
        };
        return query;
      },
    };
  },
}) } });

const { updateProductTemplate } = await import("../../app/products/templates/actions");

function editForm(overrides: Record<string, string> = {}) {
  const form = new FormData();
  for (const [field, value] of Object.entries({
    id: template.id,
    brand_id: template.brand_id,
    template_name: "Studio Desk",
    expected_pricing_version: version,
    currency: "AED",
    description: "Edited specification",
    proposed_image_url_1: "products/studio-desk.png",
    return_to: "/products/templates?template=template-id&editTemplate=template-id#template-template-id",
    ...overrides,
  })) {
    form.set(field, value);
  }
  return form;
}

test.beforeEach(() => {
  loadError = updateError = null;
  missingTemplate = staleVersion = requestFails = false;
  filters.length = writes.length = revalidated.length = 0;
});

test("accessory and required-field errors return their messages without redirecting or writing", async () => {
  assert.deepEqual(await updateProductTemplate(editForm({ accessory_pricing: "{" })), {
    ok: false, message: "Accessory Pricing JSON is invalid.",
  });
  for (const field of ["id", "brand_id", "template_name"]) {
    assert.deepEqual(await updateProductTemplate(editForm({ [field]: "" })), {
      ok: false, message: "Template id, brand, and template name are required.",
    });
  }
  assert.deepEqual(writes, []);
});

test("main, primary sub and extra sub category validation errors return without redirecting", async () => {
  const categories: Record<string, string>[] = [
    { main_category_id: "bad-main" },
    { main_category_id: "main-id", sub_category_id: "bad-sub" },
  ];
  for (const overrides of categories) {
    assert.deepEqual(await updateProductTemplate(editForm(overrides)), {
      ok: false, message: "Selected category does not belong to this brand.",
    });
  }
  assert.deepEqual(await updateProductTemplate(editForm({ extra_sub_category_ids: "extra-id" })), {
    ok: false, message: "Sub categories could not be checked.",
  });
  assert.deepEqual(writes, []);
});

test("read errors and missing templates return the existing load message without redirecting", async () => {
  loadError = { code: "42501", message: "Read denied" };
  assert.deepEqual(await updateProductTemplate(editForm()), {
    ok: false, message: "Product template could not be loaded: 42501 - Read denied",
  });
  loadError = null;
  missingTemplate = true;
  assert.deepEqual(await updateProductTemplate(editForm()), {
    ok: false, message: "Product template could not be loaded: Unknown server error",
  });
  assert.deepEqual(writes, []);
});

test("only the duplicate name index maps to the friendly message without redirecting", async () => {
  updateError = duplicateError;
  assert.deepEqual(await updateProductTemplate(editForm()), {
    ok: false,
    message: "A template named 'Studio Desk' already exists for this brand and category. Change the name or the sub category, or open the existing template to edit it.",
  });
  for (const error of [
    { code: "23505", message: 'duplicate key value violates unique constraint "other_index"' },
    { ...duplicateError, code: "42501" },
  ]) {
    updateError = error;
    assert.deepEqual(await updateProductTemplate(editForm()), {
      ok: false, message: `Product template could not be updated: ${error.code} - ${error.message}`,
    });
  }
  assert.deepEqual(revalidated, []);
});

test("missing and stale pricing versions return the same conflict message", async () => {
  const conflict = { ok: false, message: "This Product Template changed. Reload before saving." };
  assert.deepEqual(await updateProductTemplate(editForm({ expected_pricing_version: "" })), conflict);
  assert.deepEqual(writes, []);
  staleVersion = true;
  assert.deepEqual(await updateProductTemplate(editForm()), conflict);
  assert.deepEqual(filters, [["id", template.id], ["pricing_version", version]]);
  assert.deepEqual(revalidated, []);
});

test("an unexpected save failure returns the form's retry message without redirecting", async () => {
  requestFails = true;
  assert.deepEqual(await updateProductTemplate(editForm()), { ok: false, message: SAVE_REQUEST_FAILED_MESSAGE });
  assert.deepEqual(revalidated, []);
});

test("a successful edit saves the same fields with the version check and redirects back", async () => {
  await assert.rejects(updateProductTemplate(editForm()), (error) => {
    assert.ok(error instanceof Redirect);
    const target = new URL(error.message, "http://local.test");
    assert.equal(target.pathname, "/products/templates");
    assert.deepEqual(Object.fromEntries(target.searchParams), {
      template: template.id, editTemplate: template.id, message: "Product template updated.",
    });
    assert.equal(target.hash, "#template-template-id");
    return true;
  });
  assert.deepEqual(filters, [["id", template.id], ["pricing_version", version]]);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].template_name, "Studio Desk");
  assert.equal(writes[0].description, "Edited specification");
  assert.equal(writes[0].default_image_url, "products/studio-desk.png");
  assert.deepEqual(revalidated, ["/products/templates"]);
});
