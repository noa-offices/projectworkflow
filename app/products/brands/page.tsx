import Link from "next/link";
import type { ReactNode } from "react";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { Suspense } from "react";
import { ErpAppShell } from "@/components/layout/erp-app-shell";
import { ListPageSkeleton } from "@/components/layout/list-page-skeleton";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { requireProductLibraryManager } from "@/lib/auth";
import { defaultCurrency, normalizeCurrency, supportedCurrencies } from "@/lib/currencies";
import { ensureDefaultProductCategoryTree } from "@/lib/product-default-category-tree";
import { BrandCategoryTree } from "@/components/products/brand-category-tree";
import { buildBrandCategoryTrees, type BrandCategory } from "@/lib/products/brand-category-tree";
import { createClient } from "@/lib/supabase/server";
import { BrandPriceCheckMethodField } from "@/components/products/brand-price-check-method";
import { BrandsBrowser, type BrandCardRow } from "@/components/products/brands-browser";
import { parseBrandFilters } from "@/lib/products/brands-filter";
import { canApproveBrandPrices } from "@/lib/products/brand-price-permissions";
import { loadManualPriceState, type PriceCheckMode } from "@/lib/products/manual-price-check";
import {
  archiveBrand,
  archiveCategory,
  createBrand,
  createCategory,
  permanentlyDeleteBrand,
  permanentlyDeleteCategory,
  restoreBrand,
  restoreCategory,
  updateBrand,
  updateCategory,
} from "./actions";

export const dynamic = "force-dynamic";

type BrandsSearchParams = {
  message?: string | string[];
  q?: string | string[];
  status?: string | string[];
  brand?: string | string[];
  category?: string | string[];
  addBrand?: string | string[];
  editBrand?: string | string[];
  method?: string | string[];
};

type BrandsPageProps = {
  searchParams?: Promise<BrandsSearchParams>;
};

type Brand = {
  id: string;
  name: string;
  code: string | null;
  default_currency: string;
  origin: string | null;
  description: string | null;
  website: string | null;
  logo_url: string | null;
  is_active: boolean;
};

function stringParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function brandsHref(
  params: BrandsSearchParams,
  updates: Partial<
    Record<
      "q" | "status" | "method" | "brand" | "category" | "addBrand" | "editBrand",
      string | null
    >
  >,
) {
  const next = new URLSearchParams();

  for (const key of [
    "q",
    "status",
    "method",
    "brand",
    "category",
    "addBrand",
    "editBrand",
  ] as const) {
    const updatedValue = updates[key];
    const value =
      updatedValue === undefined ? stringParam(params[key]) : updates[key];

    if (value) {
      next.set(key, value);
    }
  }

  const query = next.toString();
  return `/products/brands${query ? `?${query}` : ""}`;
}

function StatusBadge({ active }: { active: boolean }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold capitalize ${
        active
          ? "border-emerald-200 bg-emerald-50 text-emerald-900"
          : "border-zinc-200 bg-zinc-100 text-zinc-600"
      }`}
    >
      {active ? "active" : "inactive"}
    </span>
  );
}

function TextInput({
  name,
  label,
  defaultValue,
  required,
}: {
  name: string;
  label: string;
  defaultValue?: string | null;
  required?: boolean;
}) {
  return (
    <label className="block">
      <span className="text-xs font-semibold uppercase text-zinc-500">
        {label}
      </span>
      <input
        name={name}
        defaultValue={defaultValue ?? ""}
        required={required}
        className="mt-1 h-10 w-full rounded-md border border-zinc-200 px-3 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
      />
    </label>
  );
}

function TextArea({
  name,
  label,
  defaultValue,
}: {
  name: string;
  label: string;
  defaultValue?: string | null;
}) {
  return (
    <label className="block md:col-span-2">
      <span className="text-xs font-semibold uppercase text-zinc-500">
        {label}
      </span>
      <textarea
        name={name}
        defaultValue={defaultValue ?? ""}
        rows={2}
        className="mt-1 w-full rounded-md border border-zinc-200 px-3 py-2 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
      />
    </label>
  );
}

function ActiveToggle({ defaultChecked = true }: { defaultChecked?: boolean }) {
  return (
    <label className="flex h-10 items-center gap-2 text-sm font-medium text-zinc-700">
      <input
        name="is_active"
        type="checkbox"
        defaultChecked={defaultChecked}
        className="h-4 w-4 rounded border-zinc-300 text-emerald-900"
      />
      Active
    </label>
  );
}

function CurrencySelect({
  defaultValue,
  label = "Default currency",
  name = "default_currency",
}: {
  defaultValue?: string | null;
  label?: string;
  name?: string;
}) {
  return (
    <label className="block">
      <span className="text-xs font-semibold uppercase text-zinc-500">
        {label}
      </span>
      <select
        name={name}
        defaultValue={normalizeCurrency(defaultValue ?? defaultCurrency)}
        className="mt-1 h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
      >
        {supportedCurrencies.map((currency) => (
          <option key={currency.code} value={currency.code}>
            {currency.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function SubmitButton({ label, pendingLabel }: { label: string; pendingLabel?: string }) {
  return (
    <PendingSubmitButton
      className="h-10 rounded-md bg-emerald-900 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800"
      pendingLabel={pendingLabel}
    >
      {label}
    </PendingSubmitButton>
  );
}

function SecondaryLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="inline-flex h-10 items-center justify-center rounded-md border border-zinc-200 px-4 text-sm font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
    >
      {label}
    </Link>
  );
}

type PriceCheckInfo = { mode: PriceCheckMode; canChange: boolean; hasSupplierLists: boolean };

function BrandForm({ brand, cancelHref, priceCheck }: { brand?: Brand; cancelHref?: string; priceCheck?: PriceCheckInfo }) {
  return (
    <form action={brand ? updateBrand : createBrand} className="grid gap-3 md:grid-cols-2">
      {brand ? <input type="hidden" name="id" value={brand.id} /> : null}
      <TextInput name="name" label="Brand name" defaultValue={brand?.name} required />
      <TextInput name="code" label="Code" defaultValue={brand?.code} />
      <CurrencySelect defaultValue={brand?.default_currency} />
      <TextInput
        name="origin"
        label="Origin / Country"
        defaultValue={brand?.origin}
      />
      <TextInput name="website" label="Website" defaultValue={brand?.website} />
      <TextInput name="logo_url" label="Logo URL" defaultValue={brand?.logo_url} />
      <TextArea
        name="description"
        label="Description"
        defaultValue={brand?.description}
      />
      {brand && priceCheck ? <BrandPriceCheckMethodField currentMode={priceCheck.mode} canChange={priceCheck.canChange} hasSupplierLists={priceCheck.hasSupplierLists} /> : null}
      <div className="flex flex-col gap-3 md:col-span-2 sm:flex-row sm:items-end sm:justify-between">
        <ActiveToggle defaultChecked={brand?.is_active ?? true} />
        <div className="flex gap-2">
          {cancelHref ? <SecondaryLink href={cancelHref} label="Cancel" /> : null}
          <SubmitButton label="Save" pendingLabel={brand ? "Saving brand..." : "Creating brand..."} />
        </div>
      </div>
    </form>
  );
}

/** True when the Brand has an active supplier definition or an imported supplier price list. Only used for the warning. */
async function brandHasSupplierPriceLists(supabase: Awaited<ReturnType<typeof createClient>>, brandId: string) {
  const [definitions, versions] = await Promise.all([
    supabase.from("supplier_source_definitions").select("id", { count: "exact", head: true }).eq("brand_id", brandId).eq("is_active", true),
    supabase.from("supplier_source_versions").select("id", { count: "exact", head: true }).eq("brand_id", brandId).eq("status", "imported"),
  ]);
  return (definitions.count ?? 0) > 0 || (versions.count ?? 0) > 0;
}

type ArchiveItem = {
  id: string;
  label: string;
  meta: string;
  categoryContext?: { brandId: string; mainId: string };
  restoreAction: (formData: FormData) => Promise<void>;
  deleteAction: (formData: FormData) => Promise<void>;
};

export default async function BrandsPage({ searchParams }: BrandsPageProps) {
  // Auth, role checks and redirects run here, before the Suspense boundary.
  const auth = await requireProductLibraryManager();
  const { user, profile, displayName } = auth;

  return (
    <ErpAppShell
      title="Brands"
      description="Manage brands, origins, categories, and subcategories used by products and materials."
      role={profile?.role ?? null}
      userDisplayName={displayName}
      userEmail={user.email}
      userAvatarUrl={profile?.avatar_url ?? null}
      userRole={profile?.role ?? null}
    >
      <Suspense fallback={<ListPageSkeleton />}>
        <BrandsContent searchParams={searchParams} auth={auth} />
      </Suspense>
    </ErpAppShell>
  );
}

async function BrandsContent({ searchParams, auth }: BrandsPageProps & { auth: Awaited<ReturnType<typeof requireProductLibraryManager>> }) {
  const { user } = auth;
  const params = (await searchParams) ?? {};
  const message = stringParam(params.message);
  const selectedBrandId = stringParam(params.brand);
  const selectedCategoryId = stringParam(params.category);
  const showAddBrand = stringParam(params.addBrand) === "1";
  const editBrandId = stringParam(params.editBrand);
  const supabase = await createClient();

  const { data: brands, error: brandsError } = await supabase
    .from("brands")
    .select("id,name,code,default_currency,origin,description,website,logo_url,is_active")
    .order("name", { ascending: true })
    .returns<Brand[]>();

  if ((brands ?? []).length) {
    try {
      await ensureDefaultProductCategoryTree({
        supabase,
        brandIds: (brands ?? []).map((brand) => brand.id),
        userId: user.id,
      });
    } catch (seedError) {
      console.error("DEFAULT PRODUCT CATEGORY BACKFILL ERROR", seedError);
    }
  }

  const { data: categories, error: categoriesError } = await supabase
    .from("product_categories")
    .select("id,brand_id,parent_id,name,code,description,is_active,sort_order")
    .order("brand_id", { ascending: true })
    .order("parent_id", { ascending: true, nullsFirst: true })
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true })
    .returns<BrandCategory[]>();

  if (brandsError) {
    console.error("BRANDS LIST ERROR", brandsError.message);
  }

  if (categoriesError) {
    console.error("CATEGORIES LIST ERROR", categoriesError.message);
  }

  const brandList = brands ?? [];
  const categoryList = categories ?? [];

  const archivedBrandList = brandList.filter((brand) => !brand.is_active);
  const archivedMainCategories = categoryList.filter(
    (category) => !category.is_active && !category.parent_id,
  );
  const archivedSubCategories = categoryList.filter(
    (category) => !category.is_active && category.parent_id,
  );
  const categoryTrees = buildBrandCategoryTrees(categoryList);
  const subcategoryCountByBrand = new Map([...categoryTrees].map(([brandId, tree]) => [
    brandId,
    tree.reduce((count, branch) => count + branch.subs.length, 0),
  ]));

  const selectedBrand = brandList.find((brand) => brand.id === selectedBrandId) ?? null;
  // Price check method: manual Brands come from the existing read function (before the migration it reads as "none").
  const canChangePriceCheck = canApproveBrandPrices(auth.profile?.role, auth.profile?.account_status);
  const manualBrands = brandList.length ? await loadManualPriceState(supabase, brandList.map((brand) => brand.id)) : new Map();
  const selectedBrandHasSupplierLists = selectedBrand ? await brandHasSupplierPriceLists(supabase, selectedBrand.id) : false;
  const selectedTree = selectedBrand ? categoryTrees.get(selectedBrand.id) ?? [] : [];

  const archiveItems: ArchiveItem[] = [
    ...archivedBrandList.map((item) => ({
      id: item.id,
      label: item.name,
      meta: "Brand",
      restoreAction: restoreBrand,
      deleteAction: permanentlyDeleteBrand,
    })),
    ...archivedMainCategories.map((item) => ({
      id: item.id,
      label: item.name,
      meta: `Main Category / ${brandList.find((brand) => brand.id === item.brand_id)?.name ?? "Unknown brand"}`,
      categoryContext: { brandId: item.brand_id, mainId: item.id },
      restoreAction: restoreCategory,
      deleteAction: permanentlyDeleteCategory,
    })),
    ...archivedSubCategories.map((item) => ({
      id: item.id,
      label: item.name,
      meta: `Sub Category / ${brandList.find((brand) => brand.id === item.brand_id)?.name ?? "Unknown brand"}`,
      categoryContext: { brandId: item.brand_id, mainId: item.parent_id ?? "" },
      restoreAction: restoreCategory,
      deleteAction: permanentlyDeleteCategory,
    })),
  ];

  const filters = parseBrandFilters((key) => stringParam(params[key as keyof BrandsSearchParams]));
  const rows: BrandCardRow[] = brandList.map((brand) => ({
    id: brand.id,
    name: brand.name,
    code: brand.code,
    origin: brand.origin,
    isActive: brand.is_active,
    method: manualBrands.has(brand.id) ? "manual" : "codes",
    mainCount: categoryTrees.get(brand.id)?.length ?? 0,
    subCount: subcategoryCountByBrand.get(brand.id) ?? 0,
    openHref: brandsHref(params, { brand: brand.id, category: null, addBrand: null, editBrand: null }),
    editHref: brandsHref(params, { brand: brand.id, category: null, addBrand: null, editBrand: brand.id }),
  }));
  // Archive (or Restore, for an archived brand) stays a server action form on the card, with the same confirmation as before.
  const cardActions: Record<string, ReactNode> = Object.fromEntries(brandList.map((brand) => [
    brand.id,
    brand.is_active ? (
      <form key="archive" action={archiveBrand}>
        <input type="hidden" name="id" value={brand.id} />
        <ConfirmSubmitButton
          message="This will move the brand to Archive. You can restore it later."
          className="inline-flex h-8 items-center justify-center rounded-md border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 transition hover:border-red-300 hover:bg-red-50"
        >
          Archive
        </ConfirmSubmitButton>
      </form>
    ) : (
      <form key="restore" action={restoreBrand}>
        <input type="hidden" name="id" value={brand.id} />
        <button type="submit" className="inline-flex h-8 items-center rounded-md border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50">
          Restore
        </button>
      </form>
    ),
  ]));
  const addForm = showAddBrand ? (
              <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-5">
                <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <h2 className="font-semibold text-zinc-950">Add Brand</h2>
                    <p className="mt-1 text-sm text-zinc-500">
                      Create the brand, then open it to manage categories and
                      subcategories.
                    </p>
                  </div>
                  <SecondaryLink
                    href={brandsHref(params, { addBrand: null, editBrand: null })}
                    label="Cancel"
                  />
                </div>
                <BrandForm
                  cancelHref={brandsHref(params, {
                    addBrand: null,
                    editBrand: null,
                  })}
                />
              </div>
            ) : null;

  const brandDetails = selectedBrand ? (
    <section aria-label="Brand details" className="border-t border-zinc-200 p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-zinc-950">Brand details</h3>
        <StatusBadge active={selectedBrand.is_active} />
      </div>
      <dl className="mt-3 grid gap-3 text-sm text-zinc-600 sm:grid-cols-3">
        <div>
          <dt className="text-xs font-semibold uppercase text-zinc-500">Code</dt>
          <dd>{selectedBrand.code ?? "-"}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase text-zinc-500">Default currency</dt>
          <dd>{selectedBrand.default_currency}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs font-semibold uppercase text-zinc-500">Website</dt>
          <dd className="truncate">
            {selectedBrand.website ? (
              <a href={selectedBrand.website} className="font-medium text-emerald-900 hover:text-emerald-800" target="_blank" rel="noreferrer">
                {selectedBrand.website}
              </a>
            ) : "-"}
          </dd>
        </div>
      </dl>
      {selectedBrand.description ? <p className="mt-3 text-sm text-zinc-500">{selectedBrand.description}</p> : null}

      <details className="mt-5" open={editBrandId === selectedBrand.id}>
        <summary className="inline-flex cursor-pointer rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50">
          Edit Brand
        </summary>
        <div className="mt-4 rounded-md border border-zinc-200 bg-zinc-50 p-4">
          <BrandForm brand={selectedBrand} priceCheck={{ mode: manualBrands.has(selectedBrand.id) ? "manual" : "supplier_codes", canChange: canChangePriceCheck, hasSupplierLists: selectedBrandHasSupplierLists }} />
        </div>
      </details>
    </section>
  ) : null;

  const editingBrand = selectedBrand?.id === editBrandId;
  const drawer = selectedBrand ? (
    <>
      {message ? <p role="status" className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-950">{message}</p> : null}
      {editingBrand ? brandDetails : null}
      <BrandCategoryTree
        key={JSON.stringify([selectedBrand.id, selectedCategoryId, message])}
        brandId={selectedBrand.id}
        tree={selectedTree}
        selectedMainId={selectedCategoryId}
        createAction={createCategory}
        updateAction={updateCategory}
        archiveAction={archiveCategory}
      />
      {editingBrand ? null : brandDetails}
    </>
  ) : null;

  return (
    <>
      <BrandsBrowser
        rows={rows}
        initialFilters={filters}
        selectedBrandId={selectedBrand?.id ?? ""}
        drawer={drawer}
        cardActions={cardActions}
        addForm={addForm}
        addHref={brandsHref(params, { addBrand: "1", editBrand: null })}
        backHref="/products"
        message={message}
      />
      <div className="px-5 pb-6 sm:px-8">
          <section className="mt-6 rounded-lg border border-zinc-200 bg-white shadow-sm">
            <div className="border-b border-zinc-200 p-4">
              <h2 className="font-semibold text-zinc-950">Archive</h2>
              <p className="mt-1 text-sm text-zinc-500">
                Restore archived brands and categories, or permanently delete
                unused records.
              </p>
            </div>
            <div className="divide-y divide-zinc-100">
              {archiveItems.map((item) => (
                <div
                  key={`${item.meta}-${item.id}`}
                  className="grid gap-3 p-4 md:grid-cols-[1fr_auto] md:items-center"
                >
                  <div>
                    <h3 className="font-semibold text-zinc-950">{item.label}</h3>
                    <p className="mt-1 text-sm text-zinc-500">{item.meta}</p>
                  </div>
                  <div className="flex flex-wrap gap-2 md:justify-end">
                    <form action={item.restoreAction}>
                      <input type="hidden" name="id" value={item.id} />
                      {item.categoryContext ? <>
                        <input type="hidden" name="brand_id" value={item.categoryContext.brandId} />
                        <input type="hidden" name="redirect_category_id" value={item.categoryContext.mainId} />
                      </> : null}
                      <button
                        type="submit"
                        className="inline-flex h-8 items-center rounded-md border border-zinc-200 px-3 text-xs font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
                      >
                        Restore
                      </button>
                    </form>
                    <form action={item.deleteAction}>
                      <input type="hidden" name="id" value={item.id} />
                      {item.categoryContext ? <>
                        <input type="hidden" name="brand_id" value={item.categoryContext.brandId} />
                        <input type="hidden" name="redirect_category_id" value={item.categoryContext.mainId} />
                      </> : null}
                      <ConfirmSubmitButton
                        message="Permanently delete this item? This cannot be undone."
                        className="inline-flex h-8 items-center rounded-md border border-red-200 px-3 text-xs font-semibold text-red-700 transition hover:border-red-300 hover:bg-red-50"
                      >
                        Delete permanently
                      </ConfirmSubmitButton>
                    </form>
                  </div>
                </div>
              ))}
              {!archiveItems.length ? (
                <p className="p-6 text-sm text-zinc-500">
                  No archived brands or categories.
                </p>
              ) : null}
            </div>
          </section>
      </div>
    </>
  );
}
