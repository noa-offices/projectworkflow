"use client";

import { useEffect, useRef, useState } from "react";
import { compressProductImageCanvas } from "@/lib/images/compress-product-image";
import { isFullRect, type CropRect } from "@/lib/images/image-crop-rect";
import { dragToPosition } from "@/lib/images/image-pan-zoom";
import { previewScale } from "@/lib/images/image-preview-scale";
import { hasRecolorEffect, type RecolorOptions } from "@/lib/images/image-recolor";
import { drawCroppedRecoloredImage, loadRecolorSource } from "@/lib/images/recolor-image-canvas";
import { resolveQuotationImageUrl } from "@/lib/quotation-image-path";
import {
  defaultImageDisplaySettings,
  imageDisplayStyle,
  normalizeImageDisplaySettings,
  type ImageDisplaySettings,
} from "@/lib/image-display-settings";
import { QuotationImageFrame } from "@/components/quotations/quotation-image-frame";
import { ImageCropOverlay } from "./image-crop-overlay";

export {
  defaultImageDisplaySettings,
  imageDisplayStyle,
  normalizeImageDisplaySettings,
  type ImageDisplaySettings,
};

const defaultColour: RecolorOptions = {
  mode: "none",
  tint: "#364152",
  strength: 100,
  brightness: 0,
  contrast: 0,
};

const colourModes = [
  { value: "none", label: "Original" },
  { value: "grayscale", label: "Black & white" },
  { value: "tint", label: "Monochrome tint" },
] as const;

const tintPresets = [
  { value: "#000000", label: "Black" },
  { value: "#364152", label: "Charcoal" },
  { value: "#777777", label: "Grey" },
  { value: "#355c86", label: "Blue" },
  { value: "#3c6b5a", label: "Green" },
  { value: "#8b503a", label: "Copper" },
  { value: "#836441", label: "Sepia" },
];

function Slider({
  label,
  max,
  min,
  onChange,
  step = 1,
  value,
}: {
  label: string;
  max: number;
  min: number;
  onChange: (value: number) => void;
  step?: number;
  value: number;
}) {
  return (
    <label className="block">
      <span className="flex items-center justify-between text-xs font-semibold uppercase text-zinc-500">
        <span>{label}</span>
        <span>{value.toFixed(step < 1 ? 2 : 0)}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-2 w-full accent-emerald-900"
      />
    </label>
  );
}

export function ImageAdjustmentDialog({
  imageUrl,
  initialMode,
  initialSettings,
  onCancel,
  onSave,
  onSaveWithImage,
  previewFrameHeight,
  previewFrameWidth,
  saving,
  sourcePath,
}: {
  imageUrl: string;
  initialMode?: "crop";
  initialSettings?: Partial<ImageDisplaySettings> | null;
  onCancel: () => void;
  onSave: (settings: ImageDisplaySettings) => void;
  onSaveWithImage?: (settings: ImageDisplaySettings, editedFile: File) => Promise<void> | void;
  previewFrameHeight?: number;
  previewFrameWidth?: number;
  saving?: boolean;
  sourcePath?: string;
}) {
  const [settings, setSettings] = useState(() => normalizeImageDisplaySettings(initialSettings));
  const [colour, setColour] = useState(defaultColour);
  const [cropMode, setCropMode] = useState(Boolean(onSaveWithImage) && initialMode === "crop");
  const [crop, setCrop] = useState<CropRect | null>(null);
  const [sourceRequest, setSourceRequest] = useState(cropMode ? 1 : 0);
  const [source, setSource] = useState<{ url: string } & ({ bitmap: ImageBitmap } | { error: string })>();
  const [processedPreview, setProcessedPreview] = useState<{ source: ImageBitmap; url: string; options: RecolorOptions; crop: CropRect | null }>();
  const [previewError, setPreviewError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [baking, setBaking] = useState(false);
  const [availableWidth, setAvailableWidth] = useState(0);
  const previewPanelRef = useRef<HTMLDivElement | null>(null);
  const cropButtonRef = useRef<HTMLButtonElement>(null);
  const loadingCropRef = useRef<HTMLButtonElement>(null);
  const dragUpdate = useRef<((clientX: number, clientY: number) => void) | null>(null);

  const frameWidth = Math.max(Math.round(previewFrameWidth ?? 180), 1);
  const frameHeight = Math.max(Math.round(previewFrameHeight ?? 112), 1);
  const scale = previewScale(frameWidth, frameHeight, Math.min(availableWidth, 560), 440);
  const zoomPercent = Math.round(settings.zoom * 100);
  const busy = saving || baking;
  const effectActive = Boolean(onSaveWithImage) && (crop !== null || hasRecolorEffect(colour));
  const loadedSource = source?.url === imageUrl ? source : undefined;
  const bitmap = loadedSource && "bitmap" in loadedSource ? loadedSource.bitmap : undefined;
  const sourceError = loadedSource && "error" in loadedSource ? loadedSource.error : "";
  const livePreview = effectActive && bitmap && processedPreview?.source === bitmap && processedPreview.crop === crop
    ? processedPreview
    : undefined;
  const canSaveImage = Boolean(bitmap && !previewError && livePreview?.options === colour);

  useEffect(() => {
    const panel = previewPanelRef.current;
    if (!panel) return;
    const observer = new ResizeObserver(([entry]) => setAvailableWidth(entry.contentRect.width));
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!sourceRequest) return;
    const controller = new AbortController();
    let loadedBitmap: ImageBitmap | undefined;

    async function loadSource() {
      const url = sourcePath ? await resolveQuotationImageUrl(sourcePath, { fresh: true }) : imageUrl;
      controller.signal.throwIfAborted();
      return loadRecolorSource(url, controller.signal);
    }

    void loadSource()
      .then((nextBitmap) => {
        if (controller.signal.aborted) {
          nextBitmap.close();
          return;
        }
        loadedBitmap = nextBitmap;
        setSource({ url: imageUrl, bitmap: nextBitmap });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setSource({ url: imageUrl, error: error instanceof Error ? error.message : "The source image could not be loaded." });
        }
      });
    return () => {
      controller.abort();
      loadedBitmap?.close();
    };
  }, [imageUrl, sourcePath, sourceRequest]);

  useEffect(() => {
    if (!bitmap || !effectActive || cropMode) return;
    const request = requestAnimationFrame(() => {
      try {
        const canvas = drawCroppedRecoloredImage(bitmap, crop, colour, 800);
        setProcessedPreview({ source: bitmap, url: canvas.toDataURL(), options: colour, crop });
        setPreviewError("");
      } catch {
        setPreviewError("Edited image preview could not be rendered.");
      }
    });
    return () => cancelAnimationFrame(request);
  }, [bitmap, colour, crop, cropMode, effectActive]);

  useEffect(() => {
    if (cropMode && !bitmap) loadingCropRef.current?.focus({ preventScroll: true });
  }, [bitmap, cropMode]);

  function requestSource() {
    if (sourceError) setSource(undefined);
    setSourceRequest((request) => !request || sourceError ? request + 1 : request);
  }

  function updateColour(patch: Partial<RecolorOptions>) {
    if (patch.mode && patch.mode !== "none") requestSource();
    setColour((current) => patch.mode === "none" ? defaultColour : { ...current, ...patch });
    setSaveError("");
    setPreviewError("");
  }

  function openCrop() {
    requestSource();
    setSaveError("");
    setCropMode(true);
  }

  function closeCrop() {
    setCropMode(false);
    requestAnimationFrame(() => cropButtonRef.current?.focus({ preventScroll: true }));
  }

  function applyCrop(rect: CropRect) {
    const nextCrop = isFullRect(rect) ? null : rect;
    if (nextCrop || crop) setSettings(defaultImageDisplaySettings);
    setCrop(nextCrop);
    setPreviewError("");
    closeCrop();
  }

  async function save() {
    if (cropMode) return;
    if (!onSaveWithImage || !effectActive) {
      onSave(settings);
      return;
    }
    if (!bitmap || !canSaveImage) return;

    setBaking(true);
    setSaveError("");
    try {
      const canvas = drawCroppedRecoloredImage(bitmap, crop, colour, 2400);
      const file = await compressProductImageCanvas(canvas, "adjusted-image.webp");
      await onSaveWithImage(settings, file);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Edited image could not be saved.");
    } finally {
      setBaking(false);
    }
  }

  function updateSettings(patch: Partial<ImageDisplaySettings>) {
    setSettings((current) => normalizeImageDisplaySettings({ ...current, ...patch }));
  }

  function adjustZoom(delta: number) {
    updateSettings({ zoom: Math.min(Math.max(settings.zoom + delta, 1), 3) });
  }

  function nudgePosition(deltaX: number, deltaY: number) {
    updateSettings({
      positionX: settings.positionX + deltaX,
      positionY: settings.positionY + deltaY,
    });
  }

  function centerImage() {
    updateSettings({ positionX: 50, positionY: 50 });
  }

  function resetAll() {
    setSettings(onSaveWithImage ? normalizeImageDisplaySettings(initialSettings) : defaultImageDisplaySettings);
    setCrop(null);
    updateColour({ mode: "none" });
  }

  function startDrag(frame: HTMLDivElement, clientX: number, clientY: number) {
    const image = frame.querySelector("img");
    if (!image?.naturalWidth || !image.naturalHeight) return;
    const bounds = frame.getBoundingClientRect();
    const size = { width: image.naturalWidth, height: image.naturalHeight };

    dragUpdate.current = (nextClientX, nextClientY) => {
      updateSettings(dragToPosition(settings, bounds, size, { x: nextClientX - clientX, y: nextClientY - clientY }));
    };
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/30 px-4 py-6">
      <div className="max-h-full w-full max-w-[980px] overflow-y-auto rounded-lg border border-zinc-200 bg-white p-4 shadow-xl">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-zinc-950">Adjust image</h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="text-xs font-semibold text-zinc-500 transition hover:text-zinc-950"
          >
            Cancel
          </button>
        </div>

        {onSaveWithImage ? (
          <p className="mt-2 text-xs text-zinc-500">Crop and colour changes create a new image for this item.</p>
        ) : null}

        {cropMode ? (
          bitmap ? (
            <ImageCropOverlay
              bitmap={bitmap}
              cellAspect={frameWidth / frameHeight}
              initialRect={crop}
              onApply={applyCrop}
              onCancel={closeCrop}
            />
          ) : (
            <div className="mt-4 space-y-3">
              {!sourceError ? <p role="status" className="text-xs text-zinc-500">Loading source image…</p> : null}
              <button
                ref={loadingCropRef}
                type="button"
                onClick={closeCrop}
                onKeyDown={(event) => {
                  if (event.key !== "Escape") return;
                  event.preventDefault();
                  event.stopPropagation();
                  closeCrop();
                }}
                className="h-9 rounded-md border border-zinc-200 px-3 text-xs font-semibold text-zinc-600"
              >
                Cancel crop
              </button>
            </div>
          )
        ) : null}

        <div className={cropMode ? "hidden" : "mt-4 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]"}>
          <div className="min-w-0 rounded-md border border-zinc-200 bg-zinc-50 p-4 lg:sticky lg:top-0">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase text-zinc-500">Preview</p>
                <p className="text-xs text-zinc-500">Preview matches quotation image cell (enlarged).</p>
              </div>
              <div className="text-right text-[11px] text-zinc-500">
                {frameWidth} x {frameHeight}
              </div>
            </div>
            <div ref={previewPanelRef} className="mt-4 flex justify-[safe_center] overflow-x-auto">
              <div className="shrink-0" style={{ width: frameWidth * scale, height: frameHeight * scale }}>
                <div
                  className="origin-top-left touch-none overflow-hidden bg-white shadow-sm outline outline-1 -outline-offset-1 outline-zinc-300"
                  style={{ width: frameWidth, height: frameHeight, transform: `scale(${scale})` }}
                  onPointerDown={(event) => {
                    if (busy || event.button !== 0 || !event.isPrimary) return;
                    event.preventDefault();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    startDrag(event.currentTarget, event.clientX, event.clientY);
                  }}
                  onPointerMove={(event) => {
                    if (!busy && event.currentTarget.hasPointerCapture(event.pointerId)) {
                      dragUpdate.current?.(event.clientX, event.clientY);
                    }
                  }}
                  onLostPointerCapture={() => { dragUpdate.current = null; }}
                >
                  <QuotationImageFrame
                    alt="Image adjustment preview"
                    className="h-full w-full cursor-move overflow-hidden"
                    imageUrl={livePreview?.url ?? imageUrl}
                    settings={settings}
                  />
                </div>
              </div>
            </div>
          </div>

          <fieldset disabled={busy} className="min-w-0 space-y-4">
            <div>
              <span className="text-xs font-semibold uppercase text-zinc-500">Fit</span>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => updateSettings({ fit: "contain", zoom: 1, positionX: 50, positionY: 50 })}
                  className={`h-9 rounded-md border text-xs font-semibold transition ${
                    settings.fit === "contain" && settings.zoom === 1
                      ? "border-emerald-900 bg-emerald-50 text-emerald-950"
                      : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300"
                  }`}
                >
                  Fit inside cell
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({ fit: "cover", zoom: Math.max(settings.zoom, 1), positionX: 50, positionY: 50 })}
                  className={`h-9 rounded-md border text-xs font-semibold capitalize transition ${
                    settings.fit === "cover"
                      ? "border-emerald-900 bg-emerald-50 text-emerald-950"
                      : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300"
                  }`}
                >
                  Fill cell
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({ zoom: 1 })}
                  className="h-9 rounded-md border border-zinc-200 bg-white text-xs font-semibold text-zinc-600 transition hover:border-zinc-300"
                >
                  Actual size
                </button>
                <button
                  type="button"
                  onClick={centerImage}
                  className="h-9 rounded-md border border-zinc-200 bg-white text-xs font-semibold text-zinc-600 transition hover:border-zinc-300"
                >
                  Center
                </button>
              </div>
            </div>

            <div className="space-y-3 rounded-md border border-zinc-200 bg-zinc-50 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase text-zinc-500">Zoom</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => adjustZoom(-0.05)}
                    className="h-8 w-8 rounded-md border border-zinc-200 bg-white text-sm font-semibold text-zinc-600 transition hover:border-zinc-300"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    min={100}
                    max={300}
                    step={5}
                    value={zoomPercent}
                    onChange={(event) => updateSettings({ zoom: Number(event.target.value) / 100 })}
                    className="h-8 w-20 rounded-md border border-zinc-200 bg-white px-2 text-center text-xs font-semibold text-zinc-700 outline-none focus:border-emerald-800"
                  />
                  <button
                    type="button"
                    onClick={() => adjustZoom(0.05)}
                    className="h-8 w-8 rounded-md border border-zinc-200 bg-white text-sm font-semibold text-zinc-600 transition hover:border-zinc-300"
                  >
                    +
                  </button>
                </div>
              </div>
              <Slider
                label="Zoom"
                min={1}
                max={3}
                step={0.05}
                value={settings.zoom}
                onChange={(zoom) => updateSettings({ zoom })}
              />
            </div>

            <div className="space-y-3 rounded-md border border-zinc-200 bg-zinc-50 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase text-zinc-500">Move</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => nudgePosition(-5, 0)}
                    className="h-8 w-8 rounded-md border border-zinc-200 bg-white text-sm font-semibold text-zinc-600 transition hover:border-zinc-300"
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgePosition(0, -5)}
                    className="h-8 w-8 rounded-md border border-zinc-200 bg-white text-sm font-semibold text-zinc-600 transition hover:border-zinc-300"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgePosition(0, 5)}
                    className="h-8 w-8 rounded-md border border-zinc-200 bg-white text-sm font-semibold text-zinc-600 transition hover:border-zinc-300"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgePosition(5, 0)}
                    className="h-8 w-8 rounded-md border border-zinc-200 bg-white text-sm font-semibold text-zinc-600 transition hover:border-zinc-300"
                  >
                    →
                  </button>
                </div>
              </div>
              <Slider
                label="Move X"
                min={0}
                max={100}
                value={settings.positionX}
                onChange={(positionX) => updateSettings({ positionX })}
              />
              <Slider
                label="Move Y"
                min={0}
                max={100}
                value={settings.positionY}
                onChange={(positionY) => updateSettings({ positionY })}
              />
              <button
                type="button"
                onClick={centerImage}
                className="h-9 rounded-md border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-600 transition hover:border-zinc-300"
              >
                Reset position
              </button>
            </div>
            {onSaveWithImage ? (
              <div className="flex items-center justify-between gap-2 rounded-md border border-zinc-200 bg-zinc-50 p-3">
                <span className="text-xs font-semibold uppercase text-zinc-500">Crop</span>
                <button
                  ref={cropButtonRef}
                  type="button"
                  onClick={openCrop}
                  className="rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs font-semibold text-zinc-700 hover:border-zinc-300"
                >
                  {crop ? "Edit crop" : "Crop"}
                </button>
              </div>
            ) : null}
            {onSaveWithImage ? (
              <details open className="space-y-3 rounded-md border border-zinc-200 bg-zinc-50 p-3">
                <summary className="cursor-pointer text-xs font-semibold uppercase text-zinc-500">Colour</summary>
                <div className="grid grid-cols-3 gap-1">
                  {colourModes.map(({ value, label }) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={colour.mode === value}
                      onClick={() => updateColour({ mode: value })}
                      className="min-h-9 rounded-md border border-zinc-200 bg-white px-1 text-xs font-semibold text-zinc-700 aria-pressed:border-emerald-900 aria-pressed:bg-emerald-900 aria-pressed:text-white"
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {colour.mode === "tint" ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {tintPresets.map(({ value, label }) => (
                      <button
                        key={value}
                        type="button"
                        aria-label={label}
                        title={label}
                        aria-pressed={colour.tint === value}
                        onClick={() => updateColour({ tint: value })}
                        style={{ backgroundColor: value }}
                        className="size-6 rounded-full border border-zinc-300 aria-pressed:ring-2 aria-pressed:ring-zinc-700 aria-pressed:ring-offset-2"
                      />
                    ))}
                    <input
                      type="color"
                      aria-label="Custom tint"
                      value={colour.tint}
                      onChange={(event) => updateColour({ tint: event.target.value })}
                      className="h-7 w-8 cursor-pointer"
                    />
                  </div>
                ) : null}
                {colour.mode !== "none" ? (
                  <>
                    <Slider label="Strength" min={0} max={100} value={colour.strength} onChange={(strength) => updateColour({ strength })} />
                    <Slider label="Brightness" min={-50} max={50} value={colour.brightness} onChange={(brightness) => updateColour({ brightness })} />
                    <Slider label="Contrast" min={-50} max={50} value={colour.contrast} onChange={(contrast) => updateColour({ contrast })} />
                  </>
                ) : null}
                {effectActive && !sourceError && !previewError && !livePreview ? (
                  <p role="status" className="text-xs text-zinc-500">Loading edited preview…</p>
                ) : null}
              </details>
            ) : null}
          </fieldset>
        </div>

        {saveError || ((cropMode || effectActive) && sourceError) || (effectActive && previewError) ? (
          <p role="alert" className="mt-4 text-xs text-red-700">{saveError || sourceError || previewError}</p>
        ) : null}
        <div className={cropMode ? "hidden" : "mt-5 flex items-center justify-between gap-3"}>
          <button
            type="button"
            onClick={resetAll}
            disabled={busy}
            className="text-xs font-semibold text-zinc-600 transition hover:text-zinc-950"
          >
            Reset
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="h-9 rounded-md border border-zinc-200 px-3 text-xs font-semibold text-zinc-600 transition hover:border-zinc-300"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={busy || (effectActive && !canSaveImage)}
              className="h-9 rounded-md bg-emerald-900 px-3 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:bg-zinc-300"
            >
              {busy ? "Saving..." : "Save"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
