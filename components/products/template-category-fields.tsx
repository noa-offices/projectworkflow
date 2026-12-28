"use client";

import { useEffect, useState } from "react";
import {
  mainCategoryForSubs,
  appendSubSelection,
  makePrimarySub,
  orderedSubSelection,
  selectionAfterMainChange,
  splitSubSelectionForMain,
  toggleSubSelection,
} from "@/lib/products/template-sub-categories";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { ProductLibraryPreviewImage } from "@/components/products/product-library-preview-image";
import { pruneImageChoices } from "@/lib/products/template-category-images";
import {
  createMainCategoryFromTemplates,
  createSubCategoryFromTemplates,
} from "@/app/products/templates/actions";

type BrandOption = {
  id: string;
  name: string;
};

type CategoryOption = {
  id: string;
  brand_id: string;
  parent_id: string | null;
  name: string;
};

function InlineQuickCategoryFields({
  brandId,
  parentId,
  returnMode = "library",
}: {
  brandId: string;
  parentId?: string | null;
  returnMode?: "add-template" | "library";
}) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <input type="hidden" name="quick_brand_id" value={brandId} />
      <input type="hidden" name="quick_parent_id" value={parentId ?? ""} />
      <input type="hidden" name="quick_return_mode" value={returnMode} />
      <label className="block">
        <span className="text-xs font-semibold uppercase text-zinc-500">Name</span>
        <input
          name="quick_name"
          className="mt-1 h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
        />
      </label>
      <label className="block">
        <span className="text-xs font-semibold uppercase text-zinc-500">Code</span>
        <input
          name="quick_code"
          className="mt-1 h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
        />
      </label>
      <label className="block md:col-span-2">
        <span className="text-xs font-semibold uppercase text-zinc-500">Description</span>
        <textarea
          name="quick_description"
          rows={4}
          className="mt-1 w-full rounded-md border border-zinc-200 px-3 py-2 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
        />
      </label>
      <div className="flex flex-col gap-3 md:col-span-2 sm:flex-row sm:items-center sm:justify-between">
        <label className="flex h-10 items-center gap-2 text-sm font-medium text-zinc-700">
          <input
            name="quick_is_active"
            type="checkbox"
            defaultChecked
            className="h-4 w-4 rounded border-zinc-300 text-emerald-900"
          />
          Active
        </label>
        <PendingSubmitButton
          formAction={
            parentId ? createSubCategoryFromTemplates : createMainCategoryFromTemplates
          }
          formNoValidate
          className="inline-flex h-10 items-center justify-center rounded-md bg-emerald-900 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800"
          pendingLabel={parentId ? "Saving subcategory..." : "Saving category..."}
        >
          Save
        </PendingSubmitButton>
      </div>
    </div>
  );
}

function CategorySelect({
  categories,
  helper,
  label,
  name,
  onChange,
  required = false,
  value,
}: {
  categories: CategoryOption[];
  helper?: string;
  label: string;
  name: string;
  onChange?: (value: string) => void;
  required?: boolean;
  value: string;
}) {
  return (
    <label className="block">
      <span className="text-xs font-semibold uppercase text-zinc-500">
        {label}
      </span>
      <select
        name={name}
        value={value}
        onChange={onChange ? (event) => onChange(event.target.value) : undefined}
        required={required}
        className="mt-1 h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
      >
        <option value="">None</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
      </select>
      {helper ? (
        <span className="mt-1 block text-xs text-zinc-500">{helper}</span>
      ) : null}
    </label>
  );
}

export function QuickCategoryForm({
  brandId,
  parentId,
  returnMode = "library",
}: {
  brandId: string;
  parentId?: string | null;
  returnMode?: "add-template" | "library";
}) {
  return (
    <form
      action={
        parentId ? createSubCategoryFromTemplates : createMainCategoryFromTemplates
      }
      className="grid gap-3 md:grid-cols-2"
    >
      <input type="hidden" name="brand_id" value={brandId} />
      <input type="hidden" name="parent_id" value={parentId ?? ""} />
      <input type="hidden" name="return_mode" value={returnMode} />
      <label className="block">
        <span className="text-xs font-semibold uppercase text-zinc-500">Name</span>
        <input
          name="name"
          required
          className="mt-1 h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
        />
      </label>
      <label className="block">
        <span className="text-xs font-semibold uppercase text-zinc-500">Code</span>
        <input
          name="code"
          className="mt-1 h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
        />
      </label>
      <label className="block md:col-span-2">
        <span className="text-xs font-semibold uppercase text-zinc-500">Description</span>
        <textarea
          name="description"
          rows={4}
          className="mt-1 w-full rounded-md border border-zinc-200 px-3 py-2 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
        />
      </label>
      <div className="flex flex-col gap-3 md:col-span-2 sm:flex-row sm:items-center sm:justify-between">
        <label className="flex h-10 items-center gap-2 text-sm font-medium text-zinc-700">
          <input
            name="is_active"
            type="checkbox"
            defaultChecked
            className="h-4 w-4 rounded border-zinc-300 text-emerald-900"
          />
          Active
        </label>
        <PendingSubmitButton
          className="inline-flex h-10 items-center justify-center rounded-md bg-emerald-900 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800"
          pendingLabel={parentId ? "Saving subcategory..." : "Saving category..."}
        >
          Save
        </PendingSubmitButton>
      </div>
    </form>
  );
}

function SubCategoryMultiSelect({
  categories,
  hadExtras,
  mainCategories,
  mainCategoryId,
  onChange,
  selectedIds,
  imageOptions,
  imageChoices,
  hadCategoryImages,
  onImageChoice,
}: {
  /** Saved image slots of the template (options of "Image for this category"). */
  imageOptions: Array<{ slot: string; label: string; path: string }>;
  /** Chosen slot per sub category id (missing = Default). */
  imageChoices: Record<string, string>;
  hadCategoryImages: boolean;
  onImageChoice: (subId: string, slot: string) => void;
  /** Every sub category of the brand (any main). */
  categories: CategoryOption[];
  hadExtras: boolean;
  mainCategories: CategoryOption[];
  /** The template's main category ("" when none). Its subs can be primary; other mains' subs are always extras. */
  mainCategoryId: string;
  onChange: (ids: string[]) => void;
  selectedIds: string[];
}) {
  const nameById = new Map(categories.map((category) => [category.id, category.name]));
  const parentById = new Map<string, string | null>(categories.map((category) => [category.id, category.parent_id]));
  const mainNameById = new Map(mainCategories.map((category) => [category.id, category.name]));
  // Ids that are no longer valid options (for example another brand) are never submitted.
  const valid = selectedIds.filter((id) => nameById.has(id));
  const split = splitSubSelectionForMain(valid, mainCategoryId, parentById);
  // Primary first, then extras in the order they were picked.
  const selected = orderedSubSelection(split.primary, split.extras);
  const chipLabel = (id: string) => `${mainNameById.get(parentById.get(id) ?? "") ?? "Main"} > ${nameById.get(id)}`;
  // Tick list grouped by main: the template's main first.
  const groups = [...mainCategories]
    .sort((a, b) => Number(b.id === mainCategoryId) - Number(a.id === mainCategoryId))
    .map((main) => ({ main, subs: categories.filter((category) => category.parent_id === main.id) }))
    .filter((group) => group.subs.length);

  return (
    <div className="block">
      <span className="text-xs font-semibold uppercase text-zinc-500">Sub Category</span>
      <input type="hidden" name="sub_category_id" value={split.primary ?? ""} />
      {split.extras.map((id) => (
        <input key={id} type="hidden" name="extra_sub_category_ids" value={id} />
      ))}
      {hadExtras ? <input type="hidden" name="had_extra_sub_categories" value="1" /> : null}
      {hadCategoryImages ? <input type="hidden" name="had_category_images" value="1" /> : null}
      {selected.map((id) => {
        const slot = imageChoices[id];
        return slot && imageOptions.some((option) => option.slot === slot) ? (
          <input key={`image-${id}`} type="hidden" name="category_image" value={`${id}|${slot}`} />
        ) : null;
      })}
      {selected.length ? (
        <div className="mt-1 flex flex-wrap gap-1.5" aria-label="Selected sub categories">
          {selected.map((id) => (
            <span
              key={id}
              className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs text-emerald-950"
            >
              {chipLabel(id)}
              {imageOptions.length ? (
                <span className="inline-flex items-center gap-1">
                  {imageChoices[id] && imageOptions.find((option) => option.slot === imageChoices[id]) ? (
                    <ProductLibraryPreviewImage
                      alt="Image for this category"
                      className="flex h-6 w-6 items-center justify-center overflow-hidden rounded border border-emerald-200 bg-white"
                      path={imageOptions.find((option) => option.slot === imageChoices[id])?.path ?? null}
                      placeholder=""
                    />
                  ) : null}
                  <select
                    aria-label={`Image for this category: ${nameById.get(id)}`}
                    title="Image for this category"
                    className="h-6 rounded border border-emerald-200 bg-white px-1 text-[10px] text-zinc-800"
                    value={imageOptions.some((option) => option.slot === imageChoices[id]) ? imageChoices[id] : ""}
                    onChange={(event) => onImageChoice(id, event.target.value)}
                  >
                    <option value="">Default</option>
                    {imageOptions.map((option) => (
                      <option key={option.slot} value={option.slot}>{option.label}</option>
                    ))}
                  </select>
                </span>
              ) : null}
              {id === split.primary ? (
                <span className="rounded-full bg-emerald-800 px-1.5 text-[10px] font-semibold text-white">Primary</span>
              ) : parentById.get(id) === mainCategoryId ? (
                <button
                  type="button"
                  className="text-[10px] font-semibold text-emerald-800 underline"
                  onClick={() => onChange(makePrimarySub(selected, id))}
                >
                  Make primary
                </button>
              ) : null}
              <button
                type="button"
                aria-label={`Remove ${nameById.get(id)}`}
                className="font-semibold text-zinc-500 hover:text-red-700"
                onClick={() => onChange(toggleSubSelection(selected, id))}
              >
                x
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="mt-1 max-h-36 overflow-y-auto rounded-md border border-zinc-200 bg-white p-2">
        {groups.length ? (
          groups.map((group) => (
            <div key={group.main.id} className="mb-1.5 last:mb-0">
              <p className="text-[11px] font-semibold uppercase text-zinc-500">{group.main.name}</p>
              {group.subs.map((category) => (
                <label key={category.id} className="flex items-center gap-2 py-0.5 pl-2 text-sm text-zinc-800">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-zinc-300 text-emerald-900"
                    checked={selected.includes(category.id)}
                    onChange={() => onChange(toggleSubSelection(selected, category.id))}
                  />
                  {category.name}
                </label>
              ))}
            </div>
          ))
        ) : (
          <span className="text-xs text-zinc-500">Choose a brand to see its sub categories.</span>
        )}
      </div>
      <span className="mt-1 block text-xs text-zinc-500">
        The primary sub category must be under the Main Category. It is used for quotations and reports. Subs of other main categories are extras for filters only.
      </span>
    </div>
  );
}

export function TemplateCategoryFields({
  allowQuickCreate,
  brands,
  categories,
  defaultBrandId,
  defaultMainCategoryId,
  defaultSubCategoryId,
  defaultExtraSubCategoryIds,
  imageOptions = [],
  defaultCategoryImages,
  appendSubRequest,
  replaceSubRequest,
  categoryImageRequest,
  onMainChange,
  onBrandChange,
}: {
  /** Saved image slots of the template, for the per-sub image selector. */
  imageOptions?: Array<{ slot: string; label: string; path: string }>;
  /** Saved image choice per sub category id. */
  defaultCategoryImages?: Record<string, string>;
  allowQuickCreate: boolean;
  brands: BrandOption[];
  categories: CategoryOption[];
  defaultBrandId?: string;
  defaultMainCategoryId?: string;
  defaultSubCategoryId?: string;
  /** Saved extra subs of the template (the primary sub is defaultSubCategoryId). */
  defaultExtraSubCategoryIds?: string[];
  /** Subs to add after the current selection, for example from a Smart Setup import. A new nonce applies once. */
  appendSubRequest?: { nonce: number; ids: string[] };
  /** Claude changes draft: the person ticked a new sub category list (primary first). Replaces the selection once per nonce. */
  replaceSubRequest?: { nonce: number; ids: string[] };
  /** Image choices per sub category id from a Claude draft (subCategoryImages). Applied once, as soon as those image slots are filled. */
  categoryImageRequest?: { nonce: number; choices: Record<string, string> };
  /** Reports the selected main category so the import review can match sub names. */
  onMainChange?: (mainCategoryId: string) => void;
  onBrandChange?: (brandId: string) => void;
}) {
  const [selectedBrandId, setSelectedBrandId] = useState(defaultBrandId ?? "");
  const [selectedMainCategoryId, setSelectedMainCategoryId] = useState(defaultMainCategoryId ?? "");
  const [selectedSubIds, setSelectedSubIds] = useState<string[]>(() =>
    orderedSubSelection(defaultSubCategoryId, defaultExtraSubCategoryIds ?? []),
  );
  const [appliedAppendNonce, setAppliedAppendNonce] = useState(appendSubRequest?.nonce ?? 0);
  const hadExtras = (defaultExtraSubCategoryIds ?? []).length > 0;
  const hadCategoryImages = Object.keys(defaultCategoryImages ?? {}).length > 0;
  const [imageChoices, setImageChoices] = useState<Record<string, string>>(() => ({ ...(defaultCategoryImages ?? {}) }));
  // A choice that points to a slot without an image (for example a pending image that was removed) is cleared.
  if (pruneImageChoices(imageChoices, imageOptions) !== imageChoices) {
    setImageChoices(pruneImageChoices(imageChoices, imageOptions));
  }
  const [appliedImageNonce, setAppliedImageNonce] = useState(0);
  if (categoryImageRequest && categoryImageRequest.nonce !== appliedImageNonce && Object.values(categoryImageRequest.choices).every((slot) => imageOptions.some((option) => option.slot === slot))) {
    setAppliedImageNonce(categoryImageRequest.nonce);
    setImageChoices((current) => ({ ...current, ...categoryImageRequest.choices }));
  }
  const [appliedReplaceNonce, setAppliedReplaceNonce] = useState(replaceSubRequest?.nonce ?? 0);
  if (replaceSubRequest && replaceSubRequest.nonce !== appliedReplaceNonce) {
    setAppliedReplaceNonce(replaceSubRequest.nonce);
    setSelectedSubIds(replaceSubRequest.ids);
  }
  if (appendSubRequest && appendSubRequest.nonce !== appliedAppendNonce) {
    const nextSubIds = appendSubSelection(selectedSubIds, appendSubRequest.ids);
    setAppliedAppendNonce(appendSubRequest.nonce);
    setSelectedSubIds(nextSubIds);
    // Subs from a Smart Setup import fill an empty Main Category with their parent.
    const nextMain = mainCategoryForSubs(selectedMainCategoryId, nextSubIds, new Map(categories.map((category) => [category.id, category.parent_id])));
    if (nextMain !== selectedMainCategoryId) setSelectedMainCategoryId(nextMain);
  }
  useEffect(() => {
    onMainChange?.(selectedMainCategoryId);
  }, [onMainChange, selectedMainCategoryId]);
  // The editor owns the brand: when it changes it from outside (Smart Setup Apply), follow it and drop categories of the old brand.
  if (defaultBrandId !== undefined && defaultBrandId !== selectedBrandId) { setSelectedBrandId(defaultBrandId); setSelectedMainCategoryId(""); setSelectedSubIds([]); }

  const mainCategoryOptions = categories.filter(
    (category) => !category.parent_id && category.brand_id === selectedBrandId,
  );
  const brandSubCategories = categories.filter(
    (category) => category.parent_id && category.brand_id === selectedBrandId,
  );
  const categoryParentById = new Map<string, string | null>(categories.map((category) => [category.id, category.parent_id]));

  const noCategoriesHelper = selectedBrandId && !mainCategoryOptions.length
    ? "No categories yet for this brand. Add categories from Brands or Product Library."
    : undefined;

  return (
    <>
      <label className="block">
        <span className="text-xs font-semibold uppercase text-zinc-500">
          Brand
        </span>
        <select
          name="brand_id"
          value={selectedBrandId}
          onChange={(event) => {
            setSelectedBrandId(event.target.value);
            setSelectedMainCategoryId("");
            setSelectedSubIds([]);
            onBrandChange?.(event.target.value);
          }}
          required
          className="mt-1 h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
        >
          <option value="">Select brand</option>
          {brands.map((brand) => (
            <option key={brand.id} value={brand.id}>
              {brand.name}
            </option>
          ))}
        </select>
        {!brands.length ? (
          <span className="mt-1 block text-xs text-zinc-500">
            Create a brand first.
          </span>
        ) : null}
      </label>

      <div className="space-y-2">
        <CategorySelect
          name="main_category_id"
          label="Main Category"
          categories={mainCategoryOptions}
          helper={noCategoriesHelper}
          required={allowQuickCreate}
          value={selectedMainCategoryId}
          onChange={(value) => {
            // Only the old primary sub is cleared; extra subs are kept.
            setSelectedSubIds((current) =>
              selectionAfterMainChange(current, selectedMainCategoryId, value, categoryParentById),
            );
            setSelectedMainCategoryId(value);
          }}
        />
        {allowQuickCreate && selectedBrandId ? (
          <details>
            <summary className="cursor-pointer text-xs font-semibold text-emerald-900">
              + New Main Category
            </summary>
            <div className="mt-2 rounded-md border border-zinc-200 bg-zinc-50 p-3">
              <InlineQuickCategoryFields
                brandId={selectedBrandId}
                returnMode="add-template"
              />
            </div>
          </details>
        ) : allowQuickCreate ? (
          <p className="text-xs text-zinc-500">
            Select a brand in the form to quick-create a main category.
          </p>
        ) : null}
      </div>

      <div className="space-y-2">
        <SubCategoryMultiSelect
          categories={brandSubCategories}
          hadExtras={hadExtras}
          imageOptions={imageOptions}
          imageChoices={imageChoices}
          hadCategoryImages={hadCategoryImages}
          onImageChoice={(subId, slot) => setImageChoices((current) => ({ ...current, [subId]: slot }))}
          mainCategories={mainCategoryOptions}
          mainCategoryId={selectedMainCategoryId}
          onChange={setSelectedSubIds}
          selectedIds={selectedSubIds}
        />
        {allowQuickCreate && selectedBrandId && selectedMainCategoryId ? (
          <details>
            <summary className="cursor-pointer text-xs font-semibold text-emerald-900">
              + New Sub Category
            </summary>
            <div className="mt-2 rounded-md border border-zinc-200 bg-zinc-50 p-3">
              <InlineQuickCategoryFields
                brandId={selectedBrandId}
                parentId={selectedMainCategoryId}
                returnMode="add-template"
              />
            </div>
          </details>
        ) : allowQuickCreate ? (
          <p className="text-xs text-zinc-500">
            Select a main category in the form to quick-create a subcategory.
          </p>
        ) : null}
      </div>
    </>
  );
}
