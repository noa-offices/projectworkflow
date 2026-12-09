import assert from "node:assert/strict";
import test, { mock } from "node:test";

type HistoryRow = Record<string, unknown>;
const id = "template-id";
const initial = {
  id, brand_id: "manual-brand", template_name: "Desk", currency: "EUR", image_settings: {},
  variant_pricing: [{ id: "one", price: 10 }, { id: "two", price: 20 }, { id: "unchanged", price: 30 }],
};
const saved = {
  ...initial, pricing_version: "42",
  variant_pricing: [{ id: "one", price: null }, { id: "two", price: 25 }, { id: "unchanged", price: 30 }],
};
const release = { id: "release-id", effectiveFrom: "2026-12-01" };
let updateFails: boolean;
let conflict: boolean;
let noEffectiveRelease: boolean;
let brand: string;
let failedHistoryPrice: unknown;
let updateCompleted: boolean;
let noPriceChanges: boolean;
let signOffFails: boolean;
const history: HistoryRow[] = [];
const signed: [string, string, string][] = [];
const releaseLookups: string[] = [];

class Redirect extends Error {}

mock.module("next/navigation", { namedExports: { redirect: (path: string) => { throw new Redirect(path); } } });
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
mock.module("@/lib/auth", { namedExports: {
  requireProductLibraryManager: async () => ({ user: { id: "user-id" }, displayName: "Test User" }),
} });
mock.module("@/lib/audit-log", { namedExports: { createAuditLog: async () => {} } });
mock.module("@/lib/products/template-picture-cleanup.server", { namedExports: {} });
mock.module("@/app/products/templates/staged-reference-files.server", { namedExports: {} });
mock.module("@/components/products/manual-price-check-actions", { namedExports: {
  getManualPriceCheckReleaseAction: async (brandId: string) => {
    releaseLookups.push(brandId);
    return brandId === "manual-brand" && !noEffectiveRelease ? release : null;
  },
  markManualPriceCheckedAction: async (templateId: string, version: string, releaseId: string) => {
    assert.equal(updateCompleted, true);
    if (signOffFails) throw new Error("Release or version changed");
    signed.push([templateId, version, releaseId]);
    return { message: "The product is marked as price checked." };
  },
} });
mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => ({
  from(table: string) {
    if (table === "product_template_detail_price_history") {
      return { insert: async (row: HistoryRow) => {
        assert.equal(updateCompleted, true);
        history.push(row);
        return { error: row.new_price === failedHistoryPrice ? { message: "Insert blocked" } : null };
      } };
    }
    if (["product_template_group_references", "product_template_row_references", "product_template_subgroup_references"].includes(table)) {
      return { select: () => ({ eq: () => ({ returns: async () => ({ data: [] }) }) }) };
    }
    assert.equal(table, "product_templates");
    return {
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...initial, brand_id: brand } }) }) }),
      update: () => {
        const query = {
          eq: () => query,
          select: () => query,
          maybeSingle: async () => {
            updateCompleted = !updateFails && !conflict;
            return {
              data: updateCompleted ? { ...(noPriceChanges ? { ...initial, pricing_version: "41" } : saved), brand_id: brand } : null,
              error: updateFails ? { code: "42501", message: "Denied" } : null,
            };
          },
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
    id, brand_id: brand, template_name: "Desk", currency: "EUR", expected_pricing_version: "41",
    prices_only_applied: "1",
    prices_only_changes: '[{"rowId":"unchanged","oldPrice":1,"newPrice":999}]',
    ...overrides,
  })) form.set(field, value);
  return form;
}

async function savedMessage(form = editForm()) {
  let message: string | null = null;
  await assert.rejects(updateProductTemplate(form), (error) => {
    assert.ok(error instanceof Redirect);
    message = new URL(error.message, "http://local.test").searchParams.get("message");
    return true;
  });
  return message;
}

test.beforeEach(() => {
  updateFails = conflict = noEffectiveRelease = updateCompleted = noPriceChanges = signOffFails = false;
  brand = "manual-brand";
  failedHistoryPrice = undefined;
  history.length = signed.length = releaseLookups.length = 0;
});

test("a marked save inserts actual database differences once per price, including null, ignoring a forged client list", async () => {
  assert.match(await savedMessage() ?? "", /2 price changes recorded in history/);
  assert.deepEqual(history.map(({ source_record_id, price_field, old_price, new_price, currency, note, changed_by, product_template_id }) =>
    [source_record_id, price_field, old_price, new_price, currency, note, changed_by, product_template_id]), [
    ['["legacy-base-model-main","one"]', "price", 10, null, "EUR", "Prices Only", "user-id", id],
    ['["legacy-base-model-main","two"]', "price", 20, 25, "EUR", "Prices Only", "user-id", id],
  ]);
  assert.deepEqual(releaseLookups, []);
});

test("an ordinary edit, failed write, or version conflict writes no price history", async () => {
  const form = editForm({ prices_only_applied: "", prices_only_check_release: release.id });
  assert.equal(await savedMessage(form), "Product template updated.");
  assert.deepEqual(history, []);
  updateFails = true;
  assert.equal((await updateProductTemplate(editForm()))?.ok, false);
  assert.deepEqual(history, []);
  updateFails = false;
  conflict = true;
  assert.equal((await updateProductTemplate(editForm()))?.ok, false);
  assert.deepEqual(history, []);
  assert.deepEqual(signed, []);
});

test("a failed history insert leaves the save intact and reports the number of missing rows", async () => {
  failedHistoryPrice = null;
  const message = await savedMessage();
  assert.equal(updateCompleted, true);
  assert.match(message ?? "", /Prices saved, but 1 history row could not be written/);
});

test("a marked save with no changed prices reports zero without inserting a row", async () => {
  noPriceChanges = true;
  assert.match(await savedMessage() ?? "", /0 price changes recorded in history/);
  assert.deepEqual(history, []);
});

test("a checked current manual release signs off at the version returned by Save", async () => {
  assert.match(await savedMessage(editForm({ prices_only_check_release: release.id })) ?? "", /marked checked for 2026-12-01/);
  assert.deepEqual(signed, [[id, "42", release.id]]);
});

test("a sign-off race warns without losing the saved prices or price history", async () => {
  signOffFails = true;
  assert.match(await savedMessage(editForm({ prices_only_check_release: release.id })) ?? "", /could not be marked price-checked/);
  assert.equal(updateCompleted, true);
  assert.equal(history.length, 2);
  assert.deepEqual(signed, []);
});

test("supplier brands, a missing release, and a changed release never sign off", async () => {
  brand = "supplier-brand";
  await savedMessage(editForm({ prices_only_check_release: release.id }));
  brand = "manual-brand";
  noEffectiveRelease = true;
  await savedMessage(editForm({ prices_only_check_release: release.id }));
  noEffectiveRelease = false;
  await savedMessage(editForm({ prices_only_check_release: "old-release" }));
  assert.deepEqual(signed, []);
});
