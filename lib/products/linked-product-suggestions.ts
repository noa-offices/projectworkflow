// Suggestions for a linked product (pedestal, screen, ...) when the user adds it to a main product.
// Pure: it only reads names and dimensions. Nothing here changes a price or a saved choice by itself;
// the builder applies a suggestion once, on "Add", and only where the user has not picked a row yet.
import { resolveLinkedProductFamily, type LinkedFamilyStored } from "./linked-product-family";

type NamedRow = {
  id?: string;
  display_name?: string | null;
  variant_name?: string | null;
  label?: string | null;
  dimension?: string | null;
};

function rowText(row: NamedRow | null | undefined) {
  return [row?.display_name, row?.variant_name, row?.label].filter(Boolean).join(" ");
}

function dimensionWidthCm(dimension: string | null | undefined) {
  const match = /\bW\s*:?\s*(\d+(?:\.\d+)?)\s*mm/i.exec(dimension ?? "") ?? /\bW\s*:\s*(\d+(?:\.\d+)?)/i.exec(dimension ?? "");
  return match ? Number(match[1]) / 10 : null;
}

/**
 * Width of one desk / one person place of the main product, in cm.
 * "R Bench 6 Persons W160 D145.2" -> 160 (the W in the name is per place; the overall W:4800 is not used).
 * Falls back to the overall dimension only for a single desk.
 */
export function mainProductUnitWidthCm(row: NamedRow | null | undefined) {
  if (!row) return null;
  const name = rowText(row);
  const fromName = /(?:^|[\s,(/-])W\s*:?\s*(\d+(?:\.\d+)?)(?=$|[\s,)/-])/i.exec(name);
  if (fromName) return Number(fromName[1]);
  const { persons, desks } = mainProductPlaces(row);
  if ((persons ?? 1) > 1 || (desks ?? 1) > 1) return null;
  return dimensionWidthCm(row.dimension);
}

/**
 * Length of a linked row in cm, from its name only: "Melamine Front Screen L160" -> 160, "L:100" -> 100.
 * Rows without a length in their name (pedestals, angular screens) never take part in width matching.
 */
export function linkedRowWidthCm(row: NamedRow | null | undefined) {
  if (!row) return null;
  const fromName = /(?:^|[\s,(/-])L\s*:?\s*(\d+(?:\.\d+)?)(?=$|[\s,)/-])/i.exec(rowText(row));
  return fromName ? Number(fromName[1]) : null;
}

/** Persons and desks of the main product, read from its row name ("6 Persons", "Desk Run 3 Desks"). */
export function mainProductPlaces(row: NamedRow | null | undefined) {
  const name = rowText(row);
  const persons = /(\d+)\s*(?:persons?|people|seats?|users?)\b/i.exec(name);
  const desks = /(\d+)\s*desks?\b/i.exec(name);
  return {
    persons: persons ? Number(persons[1]) : null,
    desks: desks ? Number(desks[1]) : null,
    bench: /\bbench/i.test(name),
    run: /\brun\b/i.test(name),
  };
}

const sameWidth = (left: number, right: number) => Math.abs(left - right) < 0.5;

/**
 * The row whose width matches the main product's width; if none, the nearest smaller one.
 * Returns null when nothing fits (the builder then keeps its usual first row).
 */
export function widthMatchedRow<T extends NamedRow>(rows: readonly T[], targetWidthCm: number | null): T | null {
  if (targetWidthCm === null || !Number.isFinite(targetWidthCm)) return null;
  let best: { row: T; width: number } | null = null;
  for (const row of rows) {
    const width = linkedRowWidthCm(row);
    if (width === null) continue;
    if (sameWidth(width, targetWidthCm)) return row;
    if (width < targetWidthCm && (!best || width > best.width)) best = { row, width };
  }
  return best?.row ?? null;
}

/** Rows with the matching width first, then the others in their usual order. */
export function rowsByWidthMatch<T extends NamedRow>(rows: readonly T[], targetWidthCm: number | null) {
  if (targetWidthCm === null) return { matching: [] as T[], others: [...rows] };
  const matching = rows.filter((row) => {
    const width = linkedRowWidthCm(row);
    return width !== null && sameWidth(width, targetWidthCm);
  });
  return { matching, others: rows.filter((row) => !matching.includes(row)) };
}

export type LinkedQuantityInput = {
  /** The link label ("Pedestal", "Screen") and the linked product's own name. */
  linkLabel?: string | null;
  childName?: string | null;
  /** The linked row that will be added, and its family name ("S1 - Melamine Front Screens"). */
  linkedRow?: NamedRow | null;
  linkedFamilyName?: string | null;
  /** The selected row of the main product. */
  mainRow?: NamedRow | null;
};

/**
 * Suggested quantity on "Add" (the user can change it):
 * pedestal = persons (or desks); front screen = persons / 2 on a bench, desks on a desk run;
 * lateral, angular and other screens = 1; anything not known = 1.
 */
export function suggestedLinkedQuantity({ linkLabel, childName, linkedRow, linkedFamilyName, mainRow }: LinkedQuantityInput) {
  const kind = `${linkLabel ?? ""} ${childName ?? ""}`;
  const places = mainProductPlaces(mainRow);
  if (/pedestal/i.test(kind)) return places.persons ?? places.desks ?? 1;
  if (/screen|panel/i.test(kind)) {
    const rowName = `${rowText(linkedRow)} ${linkedFamilyName ?? ""}`;
    if (/lateral|angular|side|freestanding|dividing/i.test(rowName)) return 1;
    if (!/front|modesty/i.test(rowName)) return 1;
    if (places.persons !== null && (places.bench || places.desks === null)) return Math.max(1, Math.ceil(places.persons / 2));
    if (places.desks !== null) return places.desks;
    return 1;
  }
  return 1;
}

/** "Pedestal" -> "Add another pedestal". */
export function linkedAddAnotherLabel(label: string) {
  return `Add another ${label.trim().toLowerCase() || "item"}`;
}

/** Placeholder of the optional position box: a hint only where it helps (screens). */
export function linkedPositionPlaceholder(label: string | null | undefined, childName: string | null | undefined, index: number) {
  if (!/screen/i.test(`${label ?? ""} ${childName ?? ""}`)) return "";
  return index === 0 ? "e.g. Front screen" : "e.g. Side screen";
}

type PricedRow = { price?: unknown; prices?: Record<string, unknown> | null; currency?: string | null; is_active?: boolean };

/** "from EUR 62": the lowest price above 0 over the linked product's active rows (Base / Model and Price Matrix cells). */
export function lowestLinkedPrice(
  variantRows: readonly PricedRow[],
  categoryGroups: readonly { items?: readonly PricedRow[] | null }[],
  fallbackCurrency: string | null | undefined,
) {
  let best: { amount: number; currency: string } | null = null;
  const consider = (value: unknown, currency: string | null | undefined) => {
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0) return;
    if (!best || amount < best.amount) best = { amount, currency: currency || fallbackCurrency || "AED" };
  };
  for (const row of variantRows) if (row.is_active !== false) consider(row.price, row.currency);
  for (const group of categoryGroups) {
    for (const row of group.items ?? []) {
      if (row.is_active === false) continue;
      for (const value of Object.values(row.prices ?? {})) consider(value, row.currency);
    }
  }
  return best as { amount: number; currency: string } | null;
}

type FamilyRow = NamedRow & { is_active?: boolean };

/**
 * What "+ Add" fills in for one linked instance: the row matching the main product's width
 * (only when the stored choice has no row yet; a picked row is never replaced) and a suggested quantity.
 */
export function linkedAddSelection({ variantGroups, categoryGroups, variantRows, nativeSystemActive, stored, mainRow, linkLabel, childName }: {
  variantGroups: readonly { id: string; group_name: string; sort_order?: number; items: readonly FamilyRow[] }[];
  categoryGroups: readonly { id?: string; group_name?: string; sort_order?: number; is_active?: boolean; items: FamilyRow[] }[];
  variantRows: readonly FamilyRow[];
  nativeSystemActive: boolean;
  stored: LinkedFamilyStored;
  mainRow: NamedRow | null | undefined;
  linkLabel?: string | null;
  childName?: string | null;
}) {
  const family = resolveLinkedProductFamily({ variantGroups: variantGroups as never, categoryGroups, variantRows, nativeSystemActive, stored });
  const targetWidth = mainProductUnitWidthCm(mainRow);
  const categoryMatch = family.categoryRow && !stored.categoryId ? widthMatchedRow(family.categoryRows, targetWidth) : null;
  const variantMatch = !family.categoryRow && family.variantRow && !stored.variantRowId ? widthMatchedRow(family.variantRows, targetWidth) : null;
  const row = categoryMatch ?? variantMatch ?? family.categoryRow ?? family.variantRow;
  const familyName = family.categoryRow
    ? family.categoryGroup?.group_name
    : variantGroups.find((group) => group.items.some((item) => item.id === row?.id))?.group_name;
  return {
    categoryId: categoryMatch?.id,
    variantRowId: variantMatch?.id,
    qty: suggestedLinkedQuantity({ linkLabel, childName, linkedRow: row, linkedFamilyName: familyName, mainRow }),
  };
}
