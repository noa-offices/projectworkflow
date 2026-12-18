"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  defaultCropMinSize,
  fitCropAspect,
  fullRect,
  moveRect,
  rectToPixels,
  resizeRect,
  type CropHandle,
  type CropRect,
} from "@/lib/images/image-crop-rect";

const handles = [
  { handle: "nw", x: "0%", y: "0%", cursor: "cursor-nwse-resize" },
  { handle: "n", x: "50%", y: "0%", cursor: "cursor-ns-resize" },
  { handle: "ne", x: "100%", y: "0%", cursor: "cursor-nesw-resize" },
  { handle: "e", x: "100%", y: "50%", cursor: "cursor-ew-resize" },
  { handle: "se", x: "100%", y: "100%", cursor: "cursor-nwse-resize" },
  { handle: "s", x: "50%", y: "100%", cursor: "cursor-ns-resize" },
  { handle: "sw", x: "0%", y: "100%", cursor: "cursor-nesw-resize" },
  { handle: "w", x: "0%", y: "50%", cursor: "cursor-ew-resize" },
] as const;

const cropShapes = [
  { value: "free", label: "Free" },
  { value: "cell", label: "Cell shape" },
  { value: "original", label: "Original" },
] as const;

type CropShape = typeof cropShapes[number]["value"];

function minimumForAspect(aspect?: number) {
  if (!aspect) return defaultCropMinSize;
  const shorterSide = Math.min(aspect, 1 / aspect);
  return shorterSide < defaultCropMinSize ? shorterSide * defaultCropMinSize : defaultCropMinSize;
}

export function ImageCropOverlay({
  bitmap,
  cellAspect,
  initialRect,
  onApply,
  onCancel,
}: {
  bitmap: ImageBitmap;
  cellAspect: number;
  initialRect: CropRect | null;
  onApply: (rect: CropRect) => void;
  onCancel: () => void;
}) {
  const [rect, setRect] = useState(initialRect ?? fullRect);
  const [shape, setShape] = useState<CropShape>("free");
  const surfaceRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<((clientX: number, clientY: number) => void) | null>(null);
  const imageAspect = bitmap.width / bitmap.height;
  const aspects = { free: undefined, cell: cellAspect / imageAspect, original: 1 };
  const aspect = aspects[shape];
  const minSize = minimumForAspect(aspect);
  const pixels = rectToPixels(rect, bitmap.width, bitmap.height);
  const selection = { left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` };

  useEffect(() => {
    surfaceRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  }, [bitmap]);

  function selectShape(value: CropShape) {
    setShape(value);
    const ratio = aspects[value];
    if (ratio) setRect((current) => fitCropAspect(current, ratio, minimumForAspect(ratio)));
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return;
    if (!event.target.closest("[data-crop-selection]")) return;
    const handle = event.target.closest<HTMLElement>("[data-crop-handle]")?.dataset.cropHandle as CropHandle | undefined;
    const surface = event.currentTarget;
    const { width, height } = surface.getBoundingClientRect();
    if (!width || !height) return;

    event.preventDefault();
    surface.focus({ preventScroll: true });
    surface.setPointerCapture(event.pointerId);
    const { clientX, clientY } = event;
    drag.current = (nextX, nextY) => {
      const delta = { x: (nextX - clientX) / width, y: (nextY - clientY) / height };
      setRect(handle ? resizeRect(rect, handle, delta, { aspect, minSize }) : moveRect(rect, delta, minSize));
    };
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const x = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
    const y = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
    if (!x && !y && event.key !== "Enter" && event.key !== "Escape") return;

    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Enter") {
      if (!event.repeat) onApply(rect);
    } else if (event.key === "Escape") {
      onCancel();
    } else {
      const step = event.shiftKey ? 0.05 : 0.01;
      setRect((current) => moveRect(current, { x: x * step, y: y * step }, minSize));
    }
  }

  return (
    <div className="mt-4 space-y-3" onKeyDown={handleKeyDown}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Crop shape">
          {cropShapes.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={shape === value}
              onClick={() => selectShape(value)}
              className="rounded-md border border-zinc-200 px-2 py-1.5 text-xs font-semibold text-zinc-700 aria-pressed:border-emerald-900 aria-pressed:bg-emerald-50"
            >
              {label}
            </button>
          ))}
        </div>
        <output className="text-xs tabular-nums text-zinc-600" aria-live="off">{pixels.w} x {pixels.h} px</output>
      </div>
      <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3">
        <div
          ref={surfaceRef}
          role="group"
          aria-label="Crop selection. Drag the handles to resize or use arrow keys to move."
          tabIndex={0}
          className="relative mx-auto max-w-full touch-none select-none rounded-sm bg-white focus-visible:outline-2 focus-visible:outline-emerald-700"
          style={{ width: Math.min(900, 480 * imageAspect), aspectRatio: imageAspect }}
          onPointerDown={startDrag}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) drag.current?.(event.clientX, event.clientY);
          }}
          onLostPointerCapture={() => { drag.current = null; }}
        >
          <canvas ref={canvasRef} aria-label="Full source image" className="absolute inset-0 h-full w-full" />
          <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
            <div className="absolute" style={{ ...selection, boxShadow: "0 0 0 2000px rgb(0 0 0 / 55%)" }} />
          </div>
          <div data-crop-selection className="absolute cursor-move border-2 border-white" style={selection}>
            {handles.map(({ handle, x, y, cursor }) => (
              <span
                key={handle}
                aria-hidden="true"
                data-crop-handle={handle}
                className={`absolute z-10 flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center ${cursor}`}
                style={{ left: x, top: y }}
              >
                <span className="size-2.5 rounded-sm border border-emerald-800 bg-white shadow-sm" />
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => { setShape("free"); setRect(fullRect); }}
          className="text-xs font-semibold text-zinc-600 hover:text-zinc-950"
        >
          Reset crop
        </button>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} className="h-9 rounded-md border border-zinc-200 px-3 text-xs font-semibold text-zinc-600">
            Cancel crop
          </button>
          <button type="button" onClick={() => onApply(rect)} className="h-9 rounded-md bg-emerald-900 px-3 text-xs font-semibold text-white">
            Apply crop
          </button>
        </div>
      </div>
    </div>
  );
}
