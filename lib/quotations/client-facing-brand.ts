/**
 * What a CLIENT document may show as brand and country, when that differs from the real one.
 * Stored in quotation_items.source_component_data.client_facing. The real values
 * (brand_name_snapshot, origin_snapshot, supplier_name_snapshot) are never changed,
 * and procurement must not use this module.
 */

export type ClientFacingValue =
  | { mode: "original" }
  | { mode: "custom"; value: string }
  | { mode: "hidden" };

export type ClientFacing = { brand: ClientFacingValue; origin: ClientFacingValue };

type RealBrandOrigin = {
  brandName?: string | null;
  origin?: string | null;
  sourceComponentData: unknown;
};

const ORIGINAL: ClientFacingValue = { mode: "original" };

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

// Anything not clearly custom or hidden is "original"; a blank custom value never means hidden.
function readValue(value: unknown): ClientFacingValue {
  const { mode, value: text } = record(value);
  if (mode === "hidden") return { mode };
  if (mode === "custom" && typeof text === "string" && text.trim()) return { mode, value: text.trim() };
  return ORIGINAL;
}

export function readClientFacing(sourceComponentData: unknown): ClientFacing {
  const stored = record(record(sourceComponentData).client_facing);
  return { brand: readValue(stored.brand), origin: readValue(stored.origin) };
}

/** A new source_component_data with the patched override. Every other key is kept. */
export function withClientFacing(sourceComponentData: unknown, patch: Partial<ClientFacing>): Record<string, unknown> {
  const current = readClientFacing(sourceComponentData);
  const next: Partial<ClientFacing> = {};
  const brand = readValue(patch.brand ?? current.brand);
  const origin = readValue(patch.origin ?? current.origin);
  if (brand.mode !== "original") next.brand = brand;
  if (origin.mode !== "original") next.origin = origin;

  const result = { ...record(sourceComponentData) };
  if (next.brand || next.origin) result.client_facing = next;
  else delete result.client_facing;
  return result;
}

function shownValue(state: ClientFacingValue, real: string | null | undefined) {
  if (state.mode === "original") return real ?? null;
  return state.mode === "custom" ? state.value : null;
}

export function resolveClientFacingBrandOrigin({
  brandName,
  origin,
  supplier,
  sourceComponentData,
}: RealBrandOrigin & { supplier?: string | null }) {
  const facing = readClientFacing(sourceComponentData);
  return {
    brand: shownValue(facing.brand, brandName),
    origin: shownValue(facing.origin, origin),
    // The real supplier name must not show under a changed or hidden brand.
    supplier: facing.brand.mode === "original" ? (supplier ?? null) : null,
    overridden: facing.brand.mode !== "original" || facing.origin.mode !== "original",
  };
}

/** Internal note for staff screens, or null when the client sees the real values. */
export function clientFacingMarker({ brandName, origin, sourceComponentData }: RealBrandOrigin) {
  const shown = resolveClientFacingBrandOrigin({ brandName, origin, sourceComponentData });
  if (!shown.overridden) return null;
  return `Shown to client as: ${shown.brand?.trim() || "no brand"}, ${shown.origin?.trim() || "no country"}`;
}
