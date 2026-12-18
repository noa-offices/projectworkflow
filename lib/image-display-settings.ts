import type { CSSProperties } from "react";

export type ImageDisplaySettings = {
  fit: "contain" | "cover";
  zoom: number;
  positionX: number;
  positionY: number;
};

export const defaultImageDisplaySettings: ImageDisplaySettings = {
  fit: "contain",
  zoom: 1,
  positionX: 50,
  positionY: 50,
};

export function imageDisplayStyle(settings: ImageDisplaySettings): CSSProperties {
  return {
    objectFit: settings.fit,
    objectPosition: `${settings.positionX}% ${settings.positionY}%`,
    transform: `scale(${settings.zoom})`,
    transformOrigin: `${settings.positionX}% ${settings.positionY}%`,
  };
}

export function finiteOr(value: unknown, fallback: number): number {
  const numeric = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof numeric === "number" && Number.isFinite(numeric) ? numeric : fallback;
}

export function normalizeImageDisplaySettings(
  settings?: Partial<Record<keyof ImageDisplaySettings, unknown>> | null,
  minimumZoom = 1,
): ImageDisplaySettings {
  const zoom = finiteOr(settings?.zoom, 1);
  return {
    fit: settings?.fit === "cover" ? "cover" : "contain",
    zoom: Math.min(Math.max(zoom > 0 ? zoom : 1, minimumZoom), 3),
    positionX: Math.min(Math.max(finiteOr(settings?.positionX, 50), 0), 100),
    positionY: Math.min(Math.max(finiteOr(settings?.positionY, 50), 0), 100),
  };
}
