/**
 * Brand, country and supplier text for the CLIENT outputs (quotation PDF, Excel,
 * specification, presentation, PowerPoint, Order Confirmation and Delivery Note).
 * Never use these for procurement documents.
 */

import { readClientFacing, resolveClientFacingBrandOrigin } from "./client-facing-brand";
import { formatBrandOriginSupplier } from "./format-quotation-row";

type Row = {
  brand_name_snapshot: string | null;
  origin_snapshot: string | null;
  supplier_name_snapshot: string | null;
  /** The override alone, when the loader selects only that part of the JSON column. */
  client_facing?: unknown;
  /** The whole JSON column, when the loader already has it. */
  source_component_data?: unknown;
};

function sourceData(item: Row) {
  return item.client_facing === undefined ? item.source_component_data : { client_facing: item.client_facing };
}

function resolve(item: Row) {
  return resolveClientFacingBrandOrigin({
    brandName: item.brand_name_snapshot,
    origin: item.origin_snapshot,
    supplier: item.supplier_name_snapshot,
    sourceComponentData: sourceData(item),
  });
}

/** PDF "origin" column: the main line and the small supplier line. */
export function clientOriginCell({ brandName, origin: realOrigin, supplier: realSupplier, clientFacing }: {
  brandName: string | null;
  origin: string | null;
  supplier: string | null;
  clientFacing?: unknown;
}) {
  const shown = resolve({ brand_name_snapshot: brandName, origin_snapshot: realOrigin, supplier_name_snapshot: realSupplier, client_facing: clientFacing });
  const { primaryLine, supplier } = formatBrandOriginSupplier({ brandName: shown.brand, origin: shown.origin, supplier: shown.supplier });
  return { primaryLine, supplier };
}

/** PDF optional "supplier_name" column. */
export function clientSupplierText(item: Row) {
  return resolve(item).supplier ?? "-";
}

/** PDF optional "supplier_notes" column. Supplier notes can name the real supplier, so a changed brand drops them. */
export function clientSupplierNotesText(item: Row & { notes: string | null; supplier_notes_snapshot: string | null }) {
  const brandUnchanged = readClientFacing(sourceData(item)).brand.mode === "original";
  return [item.notes, brandUnchanged ? item.supplier_notes_snapshot : null].filter(Boolean).join("\n") || "-";
}

/** Excel column E. */
export function excelBrandOriginText(item: Row) {
  const shown = resolve(item);
  return ([shown.brand, shown.origin].filter(Boolean).join(" - ") || shown.supplier || "-").toUpperCase();
}

/** Formatted brand, country and supplier as the client sees them. */
export function clientBrandOriginDisplay(item: Row) {
  const shown = resolve(item);
  return formatBrandOriginSupplier({ brandName: shown.brand, origin: shown.origin, supplier: shown.supplier });
}

/** "Brand - Country" for a presentation slide summary, honouring the document's switches. */
export function clientBrandOriginLine(item: Row, visible: { brand: boolean; origin: boolean }) {
  const { brand, origin } = clientBrandOriginDisplay(item);
  return [visible.brand ? brand : null, visible.origin ? origin : null].filter(Boolean).join(" - ");
}

/** The specification sheet's Brand field, "Origin / Supplier" field and the small line above the title. */
export function specificationBrandTexts(
  item: Row & { category_name_snapshot: string | null },
  visibility: { showBrand: boolean; showCategory: boolean; showOriginSupplier: boolean },
) {
  const brand = visibility.showBrand ? resolve(item).brand : null;
  const display = clientBrandOriginDisplay(item);
  const originSupplier = visibility.showOriginSupplier
    ? [display.primaryLine, display.supplier ? `Supplier: ${display.supplier}` : null].filter(Boolean).join("\n")
    : "";
  const eyebrow = brand || (visibility.showCategory ? item.category_name_snapshot : null) || "Product";
  return { brand, originSupplier, eyebrow };
}

/** Brand and country for the Order Confirmation, and the Delivery Note's "Brand / Origin" text. */
export function clientDocumentBrandOrigin(item: Omit<Row, "supplier_name_snapshot">) {
  const { brand, origin } = resolve({ ...item, supplier_name_snapshot: null });
  return { brand, origin, brandOrigin: [brand, origin].filter(Boolean).join(" / ") || null };
}

/**
 * The Delivery Note divider a row sits under. A group is named after the real supplier or brand,
 * so a custom or hidden brand replaces it. A null key marks a replaced heading.
 */
export function clientDeliveryHeading(
  item: Omit<Row, "supplier_name_snapshot">,
  group: { dedupeKey: string; displayLabel: string },
): { vendorKey: string | null; vendorLabel: string } {
  const { brand } = readClientFacing(sourceData({ ...item, supplier_name_snapshot: null }));
  if (brand.mode === "original") return { vendorKey: group.dedupeKey, vendorLabel: group.displayLabel };
  return { vendorKey: null, vendorLabel: brand.mode === "custom" ? brand.value : "Items" };
}
