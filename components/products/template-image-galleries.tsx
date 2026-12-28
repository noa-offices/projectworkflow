"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ProductTemplateImageUploader } from "@/components/products/product-template-image-uploader";
import { compressProductImage } from "@/lib/images/compress-product-image";
import { uploadProductTemplateImage } from "@/lib/quotation-image-upload";
import {
  TEMPLATE_IMPORT_APPLY_EVENT,
  TEMPLATE_IMPORT_RESET_EVENT,
  TEMPLATE_IMPORT_STATUS_EVENT,
  type QuotationRowImportDraft,
} from "@/components/products/template-import-controls";

type ProductTemplateImageField =
  | "proposed_image_url_1"
  | "proposed_image_url_2"
  | "proposed_image_url_3"
  | "proposed_image_url_4"
  | "proposed_image_url_5"
  | "proposed_image_url_6"
  | "proposed_image_url_7"
  | "proposed_image_url_8"
  | "proposed_image_url_9"
  | "proposed_image_url_10"
  | "proposed_image_url_11"
  | "proposed_image_url_12"
  | "proposed_image_url_13"
  | "proposed_image_url_14"
  | "proposed_image_url_15"
  | "proposed_image_url_16"
  | "proposed_image_url_17"
  | "proposed_image_url_18"
  | "proposed_image_url_19"
  | "proposed_image_url_20";

type Slot = {
  field: ProductTemplateImageField;
  label: string;
};

type ImageSettings = {
  fit?: "contain" | "cover";
  zoom?: number;
  positionX?: number;
  positionY?: number;
} | null | undefined;

type ImageSlotState = {
  field: ProductTemplateImageField;
  label: string;
  sessionUploadInfo: {
    compressionApplied: boolean;
    optimizedSizeBytes: number;
    originalSizeBytes: number;
  } | null;
  settings?: ImageSettings;
  value: string | null;
};

const allTemplateImageSlots: Array<{
  field: ProductTemplateImageField;
  label: string;
}> = [
  { field: "proposed_image_url_1", label: "Image 1" },
  { field: "proposed_image_url_2", label: "Image 2" },
  { field: "proposed_image_url_3", label: "Image 3" },
  { field: "proposed_image_url_4", label: "Image 4" },
  { field: "proposed_image_url_5", label: "Image 5" },
  { field: "proposed_image_url_6", label: "Image 6" },
  { field: "proposed_image_url_7", label: "Image 7" },
  { field: "proposed_image_url_8", label: "Image 8" },
  { field: "proposed_image_url_9", label: "Image 9" },
  { field: "proposed_image_url_10", label: "Image 10" },
  { field: "proposed_image_url_11", label: "Image 11" },
  { field: "proposed_image_url_12", label: "Image 12" },
  { field: "proposed_image_url_13", label: "Image 13" },
  { field: "proposed_image_url_14", label: "Image 14" },
  { field: "proposed_image_url_15", label: "Image 15" },
  { field: "proposed_image_url_16", label: "Image 16" },
  { field: "proposed_image_url_17", label: "Image 17" },
  { field: "proposed_image_url_18", label: "Image 18" },
  { field: "proposed_image_url_19", label: "Image 19" },
  { field: "proposed_image_url_20", label: "Image 20" },
];

const maxTemplateImages = allTemplateImageSlots.length;

function normalizeFormSlots(initialSlots: ImageSlotState[]) {
  const slotByField = new Map(initialSlots.map((slot) => [slot.field, slot]));

  return allTemplateImageSlots.map((slot) => {
    const existing = slotByField.get(slot.field);

    return {
      field: slot.field,
      label: slot.label,
      sessionUploadInfo: existing?.sessionUploadInfo ?? null,
      settings: existing?.settings,
      value: existing?.value ?? null,
    };
  });
}

function visibleFormSlots(slots: ImageSlotState[]) {
  const filledSlots = slots.filter((slot) => slot.value);
  const lastFilledIndex = slots.reduce(
    (highestIndex, slot, index) => (slot.value ? index : highestIndex),
    -1,
  );

  const nextAvailableSlot =
    slots.slice(lastFilledIndex + 1).find((slot) => !slot.value) ??
    slots.find((slot) => !slot.value) ??
    null;

  if (!filledSlots.length) {
    return slots[0] ? [slots[0]] : [];
  }

  return nextAvailableSlot && !nextAvailableSlot.value
    ? [...filledSlots, nextAvailableSlot]
    : filledSlots;
}

/** Image 1 becomes the template's default image, so it is the main product photo. */
export const MAIN_PRODUCT_PHOTO_LABEL = "Image 1 · Main product photo";
export const PRODUCT_PHOTO_HINT = "Image 1 is the main product photo. Photos you supply go here. Row and accessory pictures are price list diagrams and sit on their own rows.";

export function TemplateReferenceImageFieldManager({
  initialSlots,
  importDraft,
  templateExists,
  templateId,
  onSlotsChange,
  draftImageUrls,
  claudePhotoRequest,
}: {
  /** Product photos Claude uploaded for this draft (short-lived private links). Copied once into the product's images, in order. */
  draftImageUrls?: string[];
  /** Saved product, Claude changes draft: photos the person ticked, each for one Image slot (replacing what is there). Applied once per nonce. */
  claudePhotoRequest?: { nonce: number; photos: Array<{ field: string; url: string }>; onDone?: (placed: number, failed: number) => void };
  /** Reports the live slot values (including pending, unsaved images) to the form. */
  onSlotsChange?: (slots: Array<{ field: string; value: string | null }>) => void;
  initialSlots: ImageSlotState[];
  importDraft?: QuotationRowImportDraft | null;
  templateExists: boolean;
  templateId: string;
}) {
  void importDraft;
  const normalizedInitialSlots = useMemo(() => normalizeFormSlots(initialSlots), [initialSlots]);
  const initialSlotsRef = useRef(normalizedInitialSlots);
  const importedFieldsRef = useRef<Set<ProductTemplateImageField>>(new Set());
  const [slots, setSlots] = useState(() => normalizedInitialSlots);
  const renderedSlots = useMemo(() => visibleFormSlots(slots), [slots]);
  useEffect(() => {
    onSlotsChange?.(slots.map((slot) => ({ field: slot.field, value: slot.value })));
  }, [onSlotsChange, slots]);
  const [draftImageStatus, setDraftImageStatus] = useState("");
  const draftImagesStarted = useRef(false);
  useEffect(() => {
    if (draftImagesStarted.current || !draftImageUrls?.length) return;
    draftImagesStarted.current = true;
    void (async () => {
      setDraftImageStatus(`Adding ${draftImageUrls.length} product image${draftImageUrls.length === 1 ? "" : "s"} from Claude...`);
      const uploads: Array<{ path: string; info: NonNullable<ImageSlotState["sessionUploadInfo"]> }> = [];
      for (const [index, url] of draftImageUrls.entries()) {
        try {
          const response = await fetch(url);
          if (!response.ok) continue;
          const blob = await response.blob();
          const file = new File([blob], `claude-product-${index + 1}.${blob.type === "image/png" ? "png" : blob.type === "image/jpeg" ? "jpg" : "webp"}`, { type: blob.type || "image/webp" });
          const compressed = await compressProductImage(file);
          const upload = await uploadProductTemplateImage({ file: compressed.compressedFile, templateId });
          uploads.push({ path: upload.path, info: { compressionApplied: compressed.compressionApplied, optimizedSizeBytes: compressed.compressedSizeBytes, originalSizeBytes: compressed.originalSizeBytes } });
        } catch (error) {
          console.error("CLAUDE DRAFT PRODUCT IMAGE ERROR", error);
        }
      }
      if (uploads.length) {
        // Same compression as a pasted image; the size note shows under each image as it does for a manual upload.
        setSlots((current) => {
          const queue = [...uploads];
          return current.map((slot) => {
            if (slot.value || !queue.length) return slot;
            const next = queue.shift()!;
            return { ...slot, sessionUploadInfo: next.info, value: next.path };
          });
        });
      }
      setDraftImageStatus(uploads.length === draftImageUrls.length ? `${uploads.length} product image${uploads.length === 1 ? "" : "s"} from Claude added and compressed. They are saved with the template.` : `${uploads.length} of ${draftImageUrls.length} product images from Claude added.`);
    })();
  }, [draftImageUrls, templateId]);
  const claudePhotoNonce = useRef(0);
  useEffect(() => {
    if (!claudePhotoRequest || claudePhotoRequest.nonce === claudePhotoNonce.current || !claudePhotoRequest.photos.length) return;
    claudePhotoNonce.current = claudePhotoRequest.nonce;
    const request = claudePhotoRequest;
    void (async () => {
      setDraftImageStatus(`Adding ${request.photos.length} product photo${request.photos.length === 1 ? "" : "s"} from Claude...`);
      const placed: Array<{ field: string; path: string; info: NonNullable<ImageSlotState["sessionUploadInfo"]> }> = [];
      for (const photo of request.photos) {
        try {
          const response = await fetch(photo.url);
          if (!response.ok) continue;
          const blob = await response.blob();
          const file = new File([blob], `claude-${photo.field}.${blob.type === "image/png" ? "png" : blob.type === "image/jpeg" ? "jpg" : "webp"}`, { type: blob.type || "image/webp" });
          const compressed = await compressProductImage(file);
          const upload = await uploadProductTemplateImage({ file: compressed.compressedFile, templateId });
          placed.push({ field: photo.field, path: upload.path, info: { compressionApplied: compressed.compressionApplied, optimizedSizeBytes: compressed.compressedSizeBytes, originalSizeBytes: compressed.originalSizeBytes } });
        } catch (error) {
          console.error("CLAUDE CHANGES PRODUCT PHOTO ERROR", error);
        }
      }
      if (placed.length) setSlots((current) => current.map((slot) => { const next = placed.find((item) => item.field === slot.field); return next ? { ...slot, sessionUploadInfo: next.info, value: next.path } : slot; }));
      setDraftImageStatus(`${placed.length} of ${request.photos.length} product photo${request.photos.length === 1 ? "" : "s"} from Claude added. They are saved when you press Save Changes.`);
      request.onDone?.(placed.length, request.photos.length - placed.length);
    })();
  }, [claudePhotoRequest, templateId]);
  const filledImageCount = slots.filter((slot) => slot.value).length;
  const hasReachedImageLimit = filledImageCount >= maxTemplateImages;

  useEffect(() => {
    const handleApply = (event: Event) => {
      const detail = (event as CustomEvent<{
        action: string;
        draft: QuotationRowImportDraft;
        templateId: string;
      }>).detail;

      if (!detail || detail.templateId !== templateId || detail.action !== "image") {
        return;
      }

      const imageValue =
        detail.draft.proposed_image_url_snapshot ||
        detail.draft.specified_image_url_snapshot;

      if (!imageValue) {
        window.dispatchEvent(new CustomEvent(TEMPLATE_IMPORT_STATUS_EVENT, {
          detail: {
            action: "image",
            status: "No quotation row image was available to import.",
            templateId,
          },
        }));
        return;
      }

      setSlots((current) => {
        if (current.some((slot) => slot.value === imageValue)) {
          window.dispatchEvent(new CustomEvent(TEMPLATE_IMPORT_STATUS_EVENT, {
            detail: {
              action: "image",
              status: "Row image already exists in the gallery.",
              templateId,
            },
          }));
          return current;
        }

        const targetField = current.find((slot) => !slot.value)?.field ?? null;
        if (!targetField) {
          window.dispatchEvent(new CustomEvent(TEMPLATE_IMPORT_STATUS_EVENT, {
            detail: {
              action: "image",
              status: "No empty image slot is available.",
              templateId,
            },
          }));
          return current;
        }

        importedFieldsRef.current.add(targetField);
        window.dispatchEvent(new CustomEvent(TEMPLATE_IMPORT_STATUS_EVENT, {
          detail: {
            action: "image",
            status: "Row image added to gallery.",
            templateId,
          },
        }));

        return current.map((slot) => (
          slot.field === targetField ? { ...slot, sessionUploadInfo: null, value: imageValue } : slot
        ));
      });
    };

    const handleReset = (event: Event) => {
      const detail = (event as CustomEvent<{ templateId: string }>).detail;
      if (!detail || detail.templateId !== templateId) {
        return;
      }

      if (!importedFieldsRef.current.size) {
        window.dispatchEvent(new CustomEvent(TEMPLATE_IMPORT_STATUS_EVENT, {
          detail: {
            action: "image",
            status: "",
            templateId,
          },
        }));
        return;
      }

      const importedFields = new Set(importedFieldsRef.current);
      setSlots((current) => current.map((slot) => {
        if (!importedFields.has(slot.field)) {
          return slot;
        }

        return initialSlotsRef.current.find((initialSlot) => initialSlot.field === slot.field) ?? slot;
      }));
      importedFieldsRef.current = new Set();
      window.dispatchEvent(new CustomEvent(TEMPLATE_IMPORT_STATUS_EVENT, {
        detail: {
          action: "image",
          status: "",
          templateId,
        },
      }));
    };

    window.addEventListener(TEMPLATE_IMPORT_APPLY_EVENT, handleApply);
    window.addEventListener(TEMPLATE_IMPORT_RESET_EVENT, handleReset);
    return () => {
      window.removeEventListener(TEMPLATE_IMPORT_APPLY_EVENT, handleApply);
      window.removeEventListener(TEMPLATE_IMPORT_RESET_EVENT, handleReset);
    };
  }, [templateId]);

  function updateSlotValue(field: ProductTemplateImageField, value: string | null) {
    setSlots((current) =>
      current.map((slot) => (slot.field === field ? { ...slot, value } : slot)),
    );
  }

  function updateSlotUploadInfo(
    field: ProductTemplateImageField,
    sessionUploadInfo: ImageSlotState["sessionUploadInfo"],
  ) {
    setSlots((current) =>
      current.map((slot) => (
        slot.field === field ? { ...slot, sessionUploadInfo } : slot
      )),
    );
  }

  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {draftImageStatus ? <p className="text-xs font-semibold text-emerald-800 md:col-span-2 xl:col-span-4">{draftImageStatus}</p> : null}
      <p className="text-xs text-zinc-500 md:col-span-2 xl:col-span-4">{PRODUCT_PHOTO_HINT}</p>
      {slots.map((slot) => (
        <input
          key={`hidden-${slot.field}`}
          type="hidden"
          name={slot.field}
          value={slot.value ?? ""}
          readOnly
        />
      ))}
      {slots.map((slot) => (
        <input
          key={`settings-${slot.field}`}
          type="hidden"
          name={`image_settings_${slot.field}`}
          value={slot.settings ? JSON.stringify(slot.settings) : ""}
          readOnly
        />
      ))}
      {renderedSlots.map((slot, index) => {
        const isEmptyAddSlot = !slot.value;
        const label = isEmptyAddSlot ? "Add image" : index === 0 ? MAIN_PRODUCT_PHOTO_LABEL : `Image ${index + 1}`;

        return (
          <div key={slot.field}>
            <span className="text-xs font-semibold uppercase text-zinc-500">
              {label}
            </span>
            <div className="mt-2">
              <ProductTemplateImageUploader
                canEdit
                field={slot.field}
                formOnly={!templateExists}
                imageSettings={slot.settings}
                key={`${slot.field}:${slot.value ?? ""}`}
                label={isEmptyAddSlot ? "Add product reference image" : `${label} product reference image`}
                onUploadInfoChange={(uploadInfo) => updateSlotUploadInfo(slot.field, uploadInfo)}
                onValueChange={(value) => updateSlotValue(slot.field, value)}
                sessionUploadInfo={slot.sessionUploadInfo}
                templateId={templateId}
                value={slot.value}
              />
            </div>
          </div>
        );
      })}
      {hasReachedImageLimit ? (
        <div className="rounded-lg border border-dashed border-zinc-200 bg-zinc-50 p-4 text-sm text-zinc-500 md:col-span-2 xl:col-span-4">
          This template currently supports up to 20 stored images.
        </div>
      ) : null}
    </div>
  );
}

export function TemplateDetailImageGallery({
  templateId,
  visibleSlots,
}: {
  templateId: string;
  visibleSlots: Array<Slot & { settings?: ImageSettings; value: string }>;
}) {
  const [expanded, setExpanded] = useState(false);
  const initiallyVisibleSlots = visibleSlots.slice(0, 6);
  const hiddenSlots = visibleSlots.slice(6);
  const renderedSlots = expanded ? visibleSlots : initiallyVisibleSlots;

  if (!visibleSlots.length) {
    return (
      <div className="rounded-lg border border-dashed border-zinc-200 bg-zinc-50 p-6 text-sm text-zinc-500">
        No product images uploaded yet.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {renderedSlots.map((slot, index) => (
          <div key={slot.field} className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">
              Image {index + 1}
            </p>
            <ProductTemplateImageUploader
              imageSettings={slot.settings}
              key={`${slot.field}:${slot.value}`}
              label={`Image ${index + 1}`}
              templateId={templateId}
              value={slot.value}
            />
          </div>
        ))}
      </div>
      {hiddenSlots.length ? (
        <button
          type="button"
          onClick={() => setExpanded((current) => !current)}
          className="text-sm font-semibold text-emerald-900 transition hover:text-emerald-800"
        >
          {expanded ? "Show less images" : `Show more images (${hiddenSlots.length})`}
        </button>
      ) : null}
    </div>
  );
}
