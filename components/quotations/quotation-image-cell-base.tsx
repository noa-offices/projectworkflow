"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ChangeEvent, ClipboardEvent, FocusEvent, KeyboardEvent, MouseEvent } from "react";
import {
  ImageAdjustmentDialog,
  normalizeImageDisplaySettings,
  type ImageDisplaySettings,
} from "@/components/images/image-adjustment-dialog";
import { QuotationImageFrame } from "@/components/quotations/quotation-image-frame";
import { QuotationImageCellEditor, QuotationImageFloatingToolbar } from "@/components/quotations/quotation-image-cell-editor";
import {
  isDirectImageUrl,
  markQuotationImagePathFailed,
  resolveQuotationImageUrl,
} from "@/lib/quotation-image-path";

type UploadStatus = "idle" | "uploading" | "failed";

function filenameForClipboardImage(type: string) {
  const extensionByType: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };

  return `pasted-image-${Date.now()}.${extensionByType[type] ?? "png"}`;
}

function clipboardImageFile(event: ClipboardEvent<HTMLDivElement>) {
  const items = Array.from(event.clipboardData.items);
  const imageItem = items.find(
    (item) => item.kind === "file" && item.type.startsWith("image/"),
  );
  const file =
    imageItem?.getAsFile() ??
    Array.from(event.clipboardData.files).find((item) => item.type.startsWith("image/"));

  if (!file) return null;
  if (file.name) return file;

  return new File([file], filenameForClipboardImage(file.type), {
    lastModified: file.lastModified,
    type: file.type,
  });
}

export function QuotationImageCellBase({
  boxStyle,
  canEdit,
  containerClassName,
  controlsClassName,
  emptyHint,
  errorMessage,
  fieldLabel,
  imageSettings,
  onAdjustSave,
  onClear,
  onFileSelected,
  uploading,
  value,
}: {
  boxStyle?: CSSProperties;
  canEdit: boolean;
  containerClassName?: string;
  controlsClassName?: string;
  emptyHint?: string;
  errorMessage?: string;
  fieldLabel?: string;
  imageSettings?: Partial<ImageDisplaySettings> | null;
  onAdjustSave?: (settings: ImageDisplaySettings) => Promise<void> | void;
  onClear?: () => void;
  onFileSelected?: (file: File, settings?: ImageDisplaySettings) => Promise<void> | void;
  uploading?: boolean;
  value: string | null;
}) {
  const cellRef = useRef<HTMLDivElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const imageLoad = useRef<{ path: string; retried: boolean; refreshing: boolean } | null>(null);
  const [preview, setPreview] = useState<{ path: string; url: string } | null>(null);
  const [currentImageSettings, setCurrentImageSettings] = useState<ImageDisplaySettings>(
    normalizeImageDisplaySettings(imageSettings),
  );
  const [frameSize, setFrameSize] = useState({ width: 180, height: 132 });
  const [adjustment, setAdjustment] = useState<{ mode: "adjust" | "crop"; url: string; path: string } | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [filePending, setFilePending] = useState(false);
  const [editingImageValue, setEditingImageValue] = useState<string | null>(null);
  const [isSelected, setIsSelected] = useState(false);
  const [localError, setLocalError] = useState("");
  const [settingsStatus, setSettingsStatus] = useState<UploadStatus>("idle");
  const imageValue = value || "";
  const previewUrl = preview?.path === imageValue ? preview.url : "";
  const isAdjusting = adjustment !== null;
  const savingSettings = settingsStatus === "uploading";
  const canMoveImage = canEdit && Boolean(previewUrl && imageValue && onAdjustSave);
  const isEditingInCell = canMoveImage && editingImageValue === imageValue;
  const moveDisabled = Boolean(uploading || isAdjusting || savingSettings || isEditingInCell);
  const showTools = canEdit && toolsOpen && !isEditingInCell;
  const toolsBusy = filePending || uploading || savingSettings || isAdjusting;

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const handlePickerCancel = () => setFilePending(false);
    input.addEventListener("cancel", handlePickerCancel);
    return () => input.removeEventListener("cancel", handlePickerCancel);
  }, [canEdit]);

  useEffect(() => {
    if (showTools) toolsRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  }, [showTools]);

  useEffect(() => {
    if (!showTools || toolsBusy) return;
    function closeToolsFromOutside(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node) || cellRef.current?.contains(target) || toolsRef.current?.contains(target)) return;
      setToolsOpen(false);
    }
    document.addEventListener("pointerdown", closeToolsFromOutside, true);
    return () => document.removeEventListener("pointerdown", closeToolsFromOutside, true);
  }, [showTools, toolsBusy]);

  useEffect(() => {
    if (!imageValue) return;
    const load = { path: imageValue, retried: false, refreshing: false };
    imageLoad.current = load;

    void resolveQuotationImageUrl(imageValue)
      .then((url) => {
        if (imageLoad.current === load) {
          setPreview({ path: imageValue, url });
          setLocalError("");
        }
      })
      .catch((error: unknown) => {
        if (imageLoad.current === load) {
          setPreview(null);
          setLocalError(error instanceof Error ? error.message : "Image could not be loaded.");
        }
      });

    return () => {
      imageLoad.current = null;
    };
  }, [imageValue]);

  useEffect(() => {
    const frameElement = frameRef.current;
    if (!frameElement) return;

    const syncFrameSize = () => {
      const nextWidth = Math.round(frameElement.clientWidth);
      const nextHeight = Math.round(frameElement.clientHeight);

      if (nextWidth > 0 && nextHeight > 0) {
        setFrameSize({ width: nextWidth, height: nextHeight });
      }
    };

    syncFrameSize();
    const observer = new ResizeObserver(syncFrameSize);
    observer.observe(frameElement);

    return () => observer.disconnect();
  }, [canEdit, isEditingInCell, previewUrl]);

  function startInCellEdit() {
    if (!canMoveImage || moveDisabled) return;
    setToolsOpen(false);
    setLocalError("");
    setEditingImageValue(imageValue);
  }

  function stopInCellEdit() {
    setEditingImageValue(null);
    setLocalError("");
  }

  function focusCellAfterEdit() {
    if (cellRef.current?.contains(document.activeElement)) {
      cellRef.current.focus({ preventScroll: true });
    }
  }

  async function openReadOnlyImage() {
    // Open during the click so a slow signing request does not lose popup permission.
    const tab = window.open("about:blank", "_blank");
    if (!tab) return;
    tab.opener = null;
    const link = tab.document.createElement("a");
    link.rel = "noreferrer";
    const url = await resolveQuotationImageUrl(imageValue, { fresh: true }).catch(() => previewUrl);
    if (tab.closed) return;
    link.href = new URL(url, window.location.href).href;
    link.click();
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !onFileSelected) {
      setFilePending(false);
      return;
    }

    stopInCellEdit();
    setFilePending(true);
    try {
      await onFileSelected(file);
    } finally {
      setFilePending(false);
    }
  }

  async function handlePaste(event: ClipboardEvent<HTMLDivElement>) {
    if (!canEdit || uploading || savingSettings || isAdjusting || !onFileSelected) return;

    event.preventDefault();
    stopInCellEdit();
    const file = clipboardImageFile(event);

    if (!file) {
      setLocalError("Clipboard does not contain an image.");
      return;
    }

    await onFileSelected(file);
  }

  async function handleAdjustSave(settings: ImageDisplaySettings, editedFile?: File) {
    if (!onAdjustSave) return;

    setSettingsStatus("uploading");
    setLocalError("");

    try {
      if (editedFile && onFileSelected) {
        await onFileSelected(editedFile, settings);
      } else {
        await onAdjustSave(settings);
      }
      setCurrentImageSettings(settings);
      if (isEditingInCell) {
        stopInCellEdit();
        focusCellAfterEdit();
      }
      setAdjustment(null);
      setSettingsStatus("idle");
    } catch (error) {
      setSettingsStatus("failed");
      if (editedFile) throw error;
      setLocalError(
        error instanceof Error ? error.message : "Image settings could not be saved.",
      );
    }
  }

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    const nextTarget = event.relatedTarget instanceof Node ? event.relatedTarget : null;

    if (!event.currentTarget.contains(nextTarget) && !toolsRef.current?.contains(nextTarget)) {
      setIsSelected(false);
      if (!toolsBusy) setToolsOpen(false);
    }
  }

  function openTools() {
    if (canEdit && !isEditingInCell && !isAdjusting) setToolsOpen(true);
  }

  function openAdjustment(mode: "adjust" | "crop") {
    stopInCellEdit();
    cellRef.current?.focus({ preventScroll: true });
    setAdjustment({ mode, url: previewUrl, path: imageValue });
  }

  function handleCellKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!canEdit || isAdjusting || event.altKey || event.ctrlKey || event.metaKey) return;
    if (showTools && event.key === "Escape" && !toolsBusy) {
      event.preventDefault();
      event.stopPropagation();
      cellRef.current?.focus({ preventScroll: true });
      setToolsOpen(false);
    } else if (event.target === event.currentTarget && (event.key === "Enter" || event.key === "F2")) {
      event.preventDefault();
      event.stopPropagation();
      openTools();
    }
  }

  function handleCellMouseDown(event: MouseEvent<HTMLDivElement>) {
    if (
      !canEdit ||
      isAdjusting ||
      event.target instanceof HTMLButtonElement ||
      event.target instanceof HTMLInputElement
    ) {
      return;
    }

    cellRef.current?.focus();
  }

  const boxClassName =
    "relative flex h-full min-h-[72px] w-full min-w-0 flex-1 items-center justify-center overflow-hidden border border-dashed bg-white transition";
  const selectedClassName = isSelected || showTools || isEditingInCell
    ? "border-emerald-600 ring-1 ring-emerald-600"
    : "border-zinc-300";
  const effectiveError = errorMessage || (imageValue ? localError : "");
  const resolvedContainerClassName =
    containerClassName ??
    "grid h-full min-h-0 w-full grid-rows-[minmax(0,1fr)_auto] gap-1 outline-none";
  const resolvedControlsClassName =
    controlsClassName ?? "flex flex-wrap items-center justify-center gap-2";

  function handleImageError() {
    const load = imageLoad.current;
    if (load?.path !== imageValue || load.refreshing) return;

    function fail() {
      if (imageLoad.current !== load) return;
      markQuotationImagePathFailed(imageValue);
      setEditingImageValue(null);
      setPreview(null);
      setLocalError("Image could not be loaded.");
    }

    if (load.retried || isDirectImageUrl(imageValue)) return fail();
    load.retried = true;
    load.refreshing = true;
    void resolveQuotationImageUrl(imageValue, { fresh: true }).then((url) => {
      if (imageLoad.current !== load) return;
      load.refreshing = false;
      if (url === previewUrl) return fail();
      setPreview({ path: imageValue, url });
    }, fail);
  }

  const picture = (
    <span ref={frameRef} className="absolute inset-0 h-full w-full overflow-hidden">
      <QuotationImageFrame
        alt="Quotation item"
        className="h-full w-full overflow-hidden"
        imageUrl={previewUrl}
        onImageError={handleImageError}
        settings={currentImageSettings}
      />
    </span>
  );

  return (
    <div
      ref={cellRef}
      tabIndex={canEdit ? 0 : undefined}
      onBlur={handleBlur}
      onFocus={() => setIsSelected(true)}
      onMouseDown={handleCellMouseDown}
      onPaste={handlePaste}
      onKeyDown={handleCellKeyDown}
      className={resolvedContainerClassName}
      data-quotation-image-cell
      aria-label={fieldLabel ?? (canEdit ? "Quotation image cell. Paste image or upload." : "Quotation image cell")}
    >
      {isEditingInCell ? (
        <QuotationImageCellEditor
          key={imageValue}
          className={boxClassName}
          error={effectiveError}
          imageUrl={previewUrl}
          initialSettings={currentImageSettings}
          onCancel={() => {
            stopInCellEdit();
            focusCellAfterEdit();
          }}
          onImageError={handleImageError}
          onSave={handleAdjustSave}
          saving={savingSettings}
          style={boxStyle}
        />
      ) : previewUrl ? (
        canEdit ? (
          <div
            onDoubleClick={openTools}
            className={`${boxClassName} ${selectedClassName} cursor-default`}
            style={boxStyle}
            data-quotation-image-box
          >
            {picture}
          </div>
        ) : (
          <button
            type="button"
            role="link"
            aria-label="Open quotation image in a new tab"
            onClick={() => void openReadOnlyImage()}
            className={`${boxClassName} ${selectedClassName} cursor-pointer`}
            style={boxStyle}
            data-quotation-image-box
          >
            {picture}
          </button>
        )
      ) : (
        <span
          ref={frameRef}
          onDoubleClick={canEdit ? openTools : undefined}
          className={`${boxClassName} ${selectedClassName} px-2 text-center text-[11px] text-zinc-400`}
          style={boxStyle}
          data-quotation-image-box
        >
          {canEdit ? (emptyHint ?? "Double-click to upload, or paste an image") : "No image"}
        </span>
      )}

      {canEdit ? (
        <input
          ref={inputRef}
          type="file"
          tabIndex={-1}
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          onChange={handleFileChange}
        />
      ) : null}

      {showTools ? (
        <QuotationImageFloatingToolbar anchorRef={cellRef} panelRef={toolsRef}>
          <div className={resolvedControlsClassName} data-quotation-image-controls inert={isAdjusting}>
            <button
              type="button"
              onClick={() => {
                stopInCellEdit();
                if (inputRef.current) {
                  setFilePending(true);
                  inputRef.current.click();
                }
              }}
              disabled={uploading || savingSettings}
              className="text-[10px] font-semibold text-emerald-900 transition hover:text-emerald-800 disabled:text-zinc-400"
            >
              {uploading ? "Uploading..." : imageValue ? "Replace" : "Upload"}
            </button>
            <button
              type="button"
              onClick={() => {
                stopInCellEdit();
                cellRef.current?.focus();
              }}
              disabled={uploading || savingSettings}
              className="text-[10px] font-semibold text-zinc-600 transition hover:text-zinc-950 disabled:text-zinc-400"
            >
              Paste
            </button>
            {previewUrl ? (
              <button
                type="button"
                onClick={() => openAdjustment("adjust")}
                disabled={uploading || savingSettings}
                className="text-[10px] font-semibold text-zinc-600 transition hover:text-zinc-950 disabled:text-zinc-400"
              >
                Adjust
              </button>
            ) : null}
            {previewUrl && onAdjustSave && onFileSelected ? (
              <button
                type="button"
                onClick={() => openAdjustment("crop")}
                disabled={uploading || savingSettings}
                className="text-[10px] font-semibold text-zinc-600 transition hover:text-zinc-950 disabled:text-zinc-400"
              >
                Crop
              </button>
            ) : null}
            {canMoveImage ? (
              <button
                type="button"
                onClick={startInCellEdit}
                disabled={moveDisabled}
                className="text-[10px] font-semibold text-zinc-600 transition hover:text-zinc-950 disabled:text-zinc-400"
              >
                Move
              </button>
            ) : null}
            {imageValue && onClear ? (
              <button
                type="button"
                onClick={() => {
                  setToolsOpen(false);
                  stopInCellEdit();
                  onClear();
                }}
                disabled={uploading || savingSettings}
                className="text-[10px] font-semibold text-zinc-500 transition hover:text-red-700 disabled:text-zinc-400"
              >
                Remove
              </button>
            ) : null}
          </div>
        </QuotationImageFloatingToolbar>
      ) : null}

      {effectiveError && !isEditingInCell ? (
        <span className="max-w-[180px] text-center text-[10px] leading-4 text-red-700">
          {effectiveError}
        </span>
      ) : null}

      {adjustment ? (
        <ImageAdjustmentDialog
          imageUrl={adjustment.url}
          initialMode={adjustment.mode === "crop" ? "crop" : undefined}
          initialSettings={currentImageSettings}
          onCancel={() => setAdjustment(null)}
          onSave={handleAdjustSave}
          onSaveWithImage={onAdjustSave && onFileSelected ? handleAdjustSave : undefined}
          previewFrameHeight={frameSize.height}
          previewFrameWidth={frameSize.width}
          saving={settingsStatus === "uploading"}
          sourcePath={adjustment.path}
        />
      ) : null}
    </div>
  );
}
