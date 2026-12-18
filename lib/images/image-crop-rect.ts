import { finiteOr } from "../image-display-settings";

export type CropRect = { x: number; y: number; w: number; h: number };
export type CropHandle = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";
type Delta = { x: number; y: number };
type ResizeOptions = { aspect?: number; minSize?: number };

export const fullRect: Readonly<CropRect> = { x: 0, y: 0, w: 1, h: 1 };
export const defaultCropMinSize = 0.08;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function minimum(value: number) {
  return clamp(finiteOr(value, defaultCropMinSize), 0, 1);
}

function feasibleAspect(value: unknown, minSize: number) {
  const ratio = finiteOr(value, 0);
  return ratio > 0 ? clamp(ratio, minSize, 1 / minSize) : 0;
}

export function clampRect(rect: CropRect, minSize = defaultCropMinSize): CropRect {
  const min = minimum(minSize);
  const w = clamp(finiteOr(rect.w, 1), min, 1);
  const h = clamp(finiteOr(rect.h, 1), min, 1);
  return { x: clamp(finiteOr(rect.x, 0), 0, 1 - w), y: clamp(finiteOr(rect.y, 0), 0, 1 - h), w, h };
}

export function moveRect(rect: CropRect, delta: Delta, minSize = defaultCropMinSize): CropRect {
  const start = clampRect(rect, minSize);
  return clampRect({ ...start, x: start.x + finiteOr(delta.x, 0), y: start.y + finiteOr(delta.y, 0) }, minSize);
}

// Aspect is expressed in normalized coordinates: desired pixel aspect / source pixel aspect.
export function fitCropAspect(rect: CropRect, aspect: number, minSize = defaultCropMinSize): CropRect {
  const min = minimum(minSize);
  const start = clampRect(rect, min);
  const ratio = feasibleAspect(aspect, min);
  if (!ratio) return start;

  const w = clamp(Math.min(start.w, start.h * ratio), Math.max(min, min * ratio), Math.min(1, ratio));
  const h = w / ratio;
  return clampRect({ x: start.x + (start.w - w) / 2, y: start.y + (start.h - h) / 2, w, h }, 0);
}

function axis(start: number, size: number, direction: number) {
  const anchor = direction === 0 ? start + size / 2 : direction < 0 ? start + size : start;
  const limit = direction === 0 ? 2 * Math.min(anchor, 1 - anchor) : direction < 0 ? anchor : 1 - anchor;
  return { anchor, limit };
}

function axisStart(anchor: number, size: number, direction: number) {
  return anchor - size * (direction === 0 ? 0.5 : direction < 0 ? 1 : 0);
}

export function resizeRect(
  rect: CropRect,
  handle: CropHandle,
  delta: Delta,
  { aspect, minSize = defaultCropMinSize }: ResizeOptions = {},
): CropRect {
  const min = minimum(minSize);
  const ratio = feasibleAspect(aspect, min);
  const start = fitCropAspect(rect, ratio, min);
  const dirX = Number(handle.includes("e")) - Number(handle.includes("w"));
  const dirY = Number(handle.includes("s")) - Number(handle.includes("n"));
  const horizontal = axis(start.x, start.w, dirX);
  const vertical = axis(start.y, start.h, dirY);
  const dw = clamp(finiteOr(delta.x, 0), -1, 1) * dirX;
  const dh = clamp(finiteOr(delta.y, 0), -1, 1) * dirY;

  if (!ratio) {
    const w = dirX ? clamp(start.w + dw, min, horizontal.limit) : start.w;
    const h = dirY ? clamp(start.h + dh, min, vertical.limit) : start.h;
    return clampRect({ x: axisStart(horizontal.anchor, w, dirX), y: axisStart(vertical.anchor, h, dirY), w, h }, min);
  }

  // Fixed aspect: keep the opposite corner, or the opposite edge's midpoint, anchored.
  const projectedWidth = ratio >= 1
    ? (dw + dh / ratio) / (1 + (1 / ratio) ** 2)
    : ((dw * ratio + dh) * ratio) / (1 + ratio ** 2);
  const change = dirY === 0 ? dw : dirX === 0 ? dh * ratio : projectedWidth;
  const maxWidth = Math.min(horizontal.limit, vertical.limit * ratio);
  const w = clamp(start.w + change, Math.max(min, min * ratio), maxWidth);
  const h = w / ratio;
  return clampRect({ x: axisStart(horizontal.anchor, w, dirX), y: axisStart(vertical.anchor, h, dirY), w, h }, 0);
}

export function isFullRect(rect: CropRect | null): boolean {
  return rect === null || (rect.x === 0 && rect.y === 0 && rect.w === 1 && rect.h === 1);
}

export function rectToPixels(rect: CropRect, imageW: number, imageH: number): CropRect {
  const width = Math.max(1, Math.floor(finiteOr(imageW, 1)));
  const height = Math.max(1, Math.floor(finiteOr(imageH, 1)));
  const { x, y, w, h } = clampRect(rect, 0);
  const left = clamp(Math.round(x * width), 0, width - 1);
  const top = clamp(Math.round(y * height), 0, height - 1);
  const right = clamp(Math.round((x + w) * width), left + 1, width);
  const bottom = clamp(Math.round((y + h) * height), top + 1, height);
  return { x: left, y: top, w: right - left, h: bottom - top };
}
