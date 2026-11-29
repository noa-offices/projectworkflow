"use client";

import { useState } from "react";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { ProductLibraryPreviewImage } from "@/components/products/product-library-preview-image";
import {
  loadCategoryHeroCandidates,
  setCategoryHeroImage,
  type CategoryHeroCandidate,
} from "@/app/products/brands/actions";

/**
 * "Choose hero image" for one category. The list of reference images is loaded only when the panel
 * is opened. The hero is a link to an existing product image, not a copy.
 */
export function CategoryHeroPicker({
  categoryId,
  categoryName,
  currentPath,
  hasLink,
  unavailableNote,
}: {
  categoryId: string;
  categoryName: string;
  /** Resolved path of the current hero, or null. */
  currentPath: string | null;
  /** A hero link exists (it may be dead). */
  hasLink: boolean;
  unavailableNote: string;
}) {
  const [items, setItems] = useState<CategoryHeroCandidate[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function load() {
    if (items || loading) return;
    setLoading(true);
    try {
      const result = await loadCategoryHeroCandidates(categoryId);
      setItems(result.items);
      setError(result.error ?? "");
    } catch {
      setError("Images could not be loaded.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <details onToggle={(event) => { if ((event.currentTarget as HTMLDetailsElement).open) void load(); }}>
      <summary className="inline-flex h-8 cursor-pointer list-none items-center justify-center rounded-md border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50">
        Choose hero image
      </summary>
      <div className="absolute right-8 z-10 mt-2 w-[min(560px,calc(100vw-3rem))] rounded-md border border-zinc-200 bg-white p-4 text-left shadow-lg">
        <p className="text-sm font-semibold text-zinc-900">Hero image for {categoryName}</p>
        {hasLink && !currentPath ? (
          <p className="mt-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-900">{unavailableNote}</p>
        ) : null}
        {currentPath ? (
          <div className="mt-2 flex items-center gap-3">
            <ProductLibraryPreviewImage
              alt={`${categoryName} hero`}
              className="flex h-16 w-24 items-center justify-center overflow-hidden rounded border border-zinc-200 bg-zinc-50"
              path={currentPath}
              placeholder="No image"
            />
            <span className="text-xs text-zinc-600">Current hero</span>
          </div>
        ) : null}
        {hasLink ? (
          <form action={setCategoryHeroImage} className="mt-2">
            <input type="hidden" name="category_id" value={categoryId} />
            <input type="hidden" name="remove" value="1" />
            <PendingSubmitButton className="text-xs font-semibold text-red-700 underline" pendingLabel="Removing...">
              Remove hero
            </PendingSubmitButton>
          </form>
        ) : null}
        <div className="mt-3 max-h-64 overflow-y-auto">
          {loading ? <p className="text-xs text-zinc-500">Loading images...</p> : null}
          {error ? <p className="text-xs text-red-700">{error}</p> : null}
          {items && !items.length && !error ? (
            <p className="text-xs text-zinc-500">No product reference images in this category yet.</p>
          ) : null}
          <div className="grid grid-cols-3 gap-2">
            {(items ?? []).map((item) => (
              <form key={`${item.templateId}:${item.slot}`} action={setCategoryHeroImage}>
                <input type="hidden" name="category_id" value={categoryId} />
                <input type="hidden" name="template_id" value={item.templateId} />
                <input type="hidden" name="slot" value={item.slot} />
                <button type="submit" className="block w-full rounded-md border border-zinc-200 p-1 text-left transition hover:border-emerald-700" title={`Use ${item.templateName} - ${item.label}`}>
                  <ProductLibraryPreviewImage
                    alt={item.templateName}
                    className="flex h-20 w-full items-center justify-center overflow-hidden bg-zinc-50"
                    path={item.path}
                    placeholder="No image"
                  />
                  <span className="mt-1 block truncate text-[10px] text-zinc-600">{item.templateName} - {item.label}</span>
                </button>
              </form>
            ))}
          </div>
        </div>
      </div>
    </details>
  );
}
