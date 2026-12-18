"use client";

import { useState } from "react";
import {
  autosaveQuotationItemInline,
  updateQuotationItemImageSettings,
} from "@/app/quotations/actions";
import {
  QuotationImageCellBase,
} from "@/components/quotations/quotation-image-cell-base";
import type { ImageDisplaySettings } from "@/components/images/image-adjustment-dialog";
import { uploadQuotationItemImage } from "@/lib/quotation-image-upload";
import { normalizeStoredImagePath } from "@/lib/quotation-image-path";

type ImageField = "specified_image_url_snapshot" | "proposed_image_url_snapshot";

export function QuotationImageCell({
  canEdit,
  field,
  frameHeight,
  imageSettings,
  itemId,
  quotationId,
  value,
}: {
  canEdit: boolean;
  field: ImageField;
  frameHeight?: number;
  imageSettings?: Partial<ImageDisplaySettings> | null;
  itemId: string;
  quotationId: string;
  value: string | null;
}) {
  const [uploadedValue, setUploadedValue] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [status, setStatus] = useState<"idle" | "uploading" | "failed">("idle");
  const imageValue = uploadedValue || value || "";

  async function saveImagePath(path: string) {
    const formData = new FormData();
    formData.set("id", itemId);
    formData.set("quotation_id", quotationId);
    formData.set(field, path);

    const result = await autosaveQuotationItemInline(formData);
    if (!result.ok) throw new Error(result.message || "Image path could not be saved.");
    setUploadedValue(path);
  }

  async function handleFileSelected(file: File, settings?: ImageDisplaySettings) {
    setStatus("uploading");
    setErrorMessage("");

    let editedImageError: string | undefined;
    try {
      const upload = await uploadQuotationItemImage({ file, itemId, quotationId });
      editedImageError = "The edited image could not be linked. The previous image and crop are still in use.";
      await saveImagePath(normalizeStoredImagePath(upload.bucket, upload.path));
      if (settings) {
        editedImageError = "Image saved. Crop settings could not be saved. Close and reopen Adjust to save the crop again.";
        await handleAdjustSave(settings);
      }
      setStatus("idle");
    } catch (error) {
      setStatus("failed");
      const message = error instanceof Error ? error.message : "Image upload failed.";
      if (settings) {
        throw new Error(editedImageError ?? message);
      }
      setErrorMessage(message);
    }
  }

  async function handleAdjustSave(settings: ImageDisplaySettings) {
    const formData = new FormData();
    formData.set("id", itemId);
    formData.set("quotation_id", quotationId);
    formData.set("image_field", field);
    formData.set("image_fit", settings.fit);
    formData.set("image_zoom", String(settings.zoom));
    formData.set("image_position_x", String(settings.positionX));
    formData.set("image_position_y", String(settings.positionY));

    const result = await updateQuotationItemImageSettings(formData);

    if (!result.ok) {
      throw new Error(result.message || "Image settings could not be saved.");
    }
  }

  return (
    <QuotationImageCellBase
      boxStyle={frameHeight ? { height: `${frameHeight}px`, minHeight: `${Math.min(frameHeight, 96)}px` } : undefined}
      canEdit={canEdit}
      errorMessage={errorMessage}
      imageSettings={imageSettings}
      onAdjustSave={handleAdjustSave}
      onFileSelected={handleFileSelected}
      uploading={status === "uploading"}
      value={imageValue}
    />
  );
}
