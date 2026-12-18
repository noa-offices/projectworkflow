import { finiteOr, normalizeImageDisplaySettings, type ImageDisplaySettings } from "../image-display-settings";

type Size = { width: number; height: number };
type Point = { x: number; y: number };
type Position = Pick<ImageDisplaySettings, "positionX" | "positionY">;

export function dragToPosition(
  settings: ImageDisplaySettings,
  frame: Size,
  image: Size,
  delta: Point,
): Position {
  const { fit, zoom, positionX, positionY } = normalizeImageDisplaySettings(settings);
  if (![frame.width, frame.height, image.width, image.height].every((size) => Number.isFinite(size) && size > 0)) {
    return { positionX, positionY };
  }

  const ratios = [frame.width / image.width, frame.height / image.height];
  const fitScale = fit === "cover" ? Math.max(...ratios) : Math.min(...ratios);

  // For fraction p, object-position offsets by p * (frame - fitted).
  // Scaling around p * frame gives a final offset of p * (frame - zoom * fitted).
  const spanX = frame.width - zoom * fitScale * image.width;
  const spanY = frame.height - zoom * fitScale * image.height;
  return nudgePosition(
    { positionX, positionY },
    Math.abs(spanX) < 1e-6 ? 0 : (finiteOr(delta.x, 0) / spanX) * 100,
    Math.abs(spanY) < 1e-6 ? 0 : (finiteOr(delta.y, 0) / spanY) * 100,
  );
}

export function clampZoom(value: unknown): number {
  return normalizeImageDisplaySettings({ zoom: value }).zoom;
}

export function wheelToZoom(deltaY: number, current: number): number {
  // 100 CSS pixels is one step; keep fractional deltas from a trackpad.
  return clampZoom(clampZoom(current) - finiteOr(deltaY, 0) * 0.0005);
}

export function nudgePosition(position: Position, x: number, y: number, shift = false): Position {
  const start = normalizeImageDisplaySettings(position);
  const step = shift ? 5 : 1;
  return {
    positionX: Math.min(100, Math.max(0, start.positionX + finiteOr(x, 0) * step)),
    positionY: Math.min(100, Math.max(0, start.positionY + finiteOr(y, 0) * step)),
  };
}
