import { ProductLibraryPreviewImage } from "@/components/products/product-library-preview-image";

/** Hero banner at the top of a category view. Fixed height, never cropped. Renders nothing without a hero. */
export function CategoryHeroBanner({ alt, path }: { alt: string; path: string | null }) {
  if (!path) return null;
  return (
    <div className="mb-4 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50" data-category-hero>
      <ProductLibraryPreviewImage
        alt={alt}
        className="flex h-40 w-full items-center justify-center sm:h-48"
        path={path}
        placeholder=""
      />
    </div>
  );
}
