"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { defaultImageDisplaySettings, type ImageDisplaySettings } from "@/lib/image-display-settings";
import { clampZoom, dragToPosition, nudgePosition, wheelToZoom } from "@/lib/images/image-pan-zoom";
import { QuotationImageFrame } from "./quotation-image-frame";

const controlClass = "min-h-5 rounded border border-zinc-200 bg-white px-1 text-[10px] font-semibold text-zinc-700 aria-pressed:border-emerald-700 aria-pressed:bg-emerald-50 disabled:opacity-50";

export function QuotationImageCellEditor({
  className,
  error,
  imageUrl,
  initialSettings,
  onCancel,
  onImageError,
  onSave,
  saving,
  style,
}: {
  className: string;
  error: string;
  imageUrl: string;
  initialSettings: ImageDisplaySettings;
  onCancel: () => void;
  onImageError: () => void;
  onSave: (settings: ImageDisplaySettings) => Promise<void>;
  saving: boolean;
  style?: CSSProperties;
}) {
  const [draft, setDraft] = useState(initialSettings);
  const [dragging, setDragging] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const drag = useRef<((event: PointerEvent<HTMLDivElement>) => void) | null>(null);
  const savePending = useRef(false);

  useEffect(() => {
    editorRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;

    function wheel(event: WheelEvent) {
      event.preventDefault();
      event.stopPropagation();
      if (savePending.current || drag.current) return;
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 100 / 3
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 100 : 1;
      setDraft((current) => ({ ...current, zoom: wheelToZoom(event.deltaY * unit, current.zoom) }));
    }

    surface.addEventListener("wheel", wheel, { passive: false });
    return () => surface.removeEventListener("wheel", wheel);
  }, []);

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (saving || event.button !== 0 || !event.isPrimary) return;
    const surface = event.currentTarget;
    const image = surface.querySelector("img");
    if (!image?.naturalWidth || !image.naturalHeight) return;

    event.preventDefault();
    editorRef.current?.focus({ preventScroll: true });
    surface.setPointerCapture(event.pointerId);
    const frame = surface.getBoundingClientRect();
    const size = { width: image.naturalWidth, height: image.naturalHeight };
    const { clientX, clientY } = event;

    setDragging(true);
    drag.current = (next) => setDraft((current) => ({
      ...current,
      ...dragToPosition(draft, frame, size, { x: next.clientX - clientX, y: next.clientY - clientY }),
    }));
  }

  function stepZoom(step: number) {
    setDraft((current) => ({ ...current, zoom: clampZoom(current.zoom + step) }));
  }

  async function save() {
    if (savePending.current || dragging) return;
    savePending.current = true;
    try {
      await onSave(draft);
    } finally {
      savePending.current = false;
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    switch (event.key) {
      case "ArrowLeft":
      case "ArrowRight":
      case "ArrowUp":
      case "ArrowDown": {
        event.preventDefault();
        if (saving || dragging) return;
        const x = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
        const y = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
        setDraft((current) => ({ ...current, ...nudgePosition(current, x, y, event.shiftKey) }));
        break;
      }
      case "+":
      case "-":
        event.preventDefault();
        if (!saving && !dragging) stepZoom(event.key === "+" ? 0.1 : -0.1);
        break;
      case "Enter":
        event.preventDefault();
        if (!saving && !event.repeat) void save();
        break;
      case "Escape":
        event.preventDefault();
        if (!saving) onCancel();
        break;
    }
  }

  return (
    <div
      ref={editorRef}
      tabIndex={0}
      role="group"
      aria-label="Move and zoom quotation image"
      className={`${className} border-emerald-600 outline outline-2 -outline-offset-2 outline-emerald-600`}
      style={style}
      data-quotation-image-box
      onKeyDown={handleKeyDown}
      onKeyUp={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onDragStart={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <div
        ref={surfaceRef}
        className={`absolute inset-0 touch-none select-none ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
        onPointerDown={startDrag}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) drag.current?.(event);
        }}
        onLostPointerCapture={() => {
          drag.current = null;
          setDragging(false);
        }}
      >
        <QuotationImageFrame
          alt="Quotation item"
          className="h-full w-full overflow-hidden"
          imageUrl={imageUrl}
          settings={draft}
          onImageError={onImageError}
        />
      </div>
      <fieldset
        aria-label="Image editing controls"
        disabled={saving || dragging}
        className="absolute inset-x-0 bottom-0 z-10 min-w-0 max-h-full overflow-y-auto border-t border-emerald-200 bg-white/95 p-1"
      >
        <div className="flex flex-wrap justify-center gap-0.5">
          <button type="button" aria-label="Zoom out" className={controlClass} onClick={() => stepZoom(-0.1)}>−</button>
          <button type="button" aria-label="Zoom in" className={controlClass} onClick={() => stepZoom(0.1)}>+</button>
          <button type="button" aria-pressed={draft.fit === "contain" && draft.zoom === 1} className={controlClass} onClick={() => setDraft(defaultImageDisplaySettings)}>Fit</button>
          <button type="button" aria-pressed={draft.fit === "cover"} className={controlClass} onClick={() => setDraft((current) => ({ ...current, fit: "cover", positionX: 50, positionY: 50 }))}>Fill</button>
          <button type="button" className={controlClass} onClick={() => setDraft(defaultImageDisplaySettings)}>Reset</button>
          <button type="button" className={controlClass} onClick={onCancel}>Cancel</button>
          <button type="button" className={`${controlClass} text-emerald-800`} onClick={() => void save()}>{saving ? "Saving…" : "Done"}</button>
        </div>
        {error ? <p role="alert" className="break-words text-center text-[10px] leading-3 text-red-700">{error}</p> : null}
      </fieldset>
    </div>
  );
}
