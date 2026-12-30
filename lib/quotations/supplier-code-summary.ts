/**
 * The supplier codes of a quotation line, for office documents only (Purchase Order, Procurement RFQ).
 * Client documents (quotation PDF / Excel, order confirmation, delivery note) never use this module.
 *
 * Pure and client-safe: the PO and RFQ editors re-format the summary when the document quantity is changed.
 */
import { readPriceComponents, type PriceComponent } from "../products/price-components";

export type SupplierCodeEntry = {
  code: string;
  label: string;
  /**
   * The supplier lines this entry is built from, for one unit of the quotation line (the row's own parts already
   * multiplied by the entry's own quantity, e.g. 2 accessories of a run of 3 desks = starter x 2, add-on x 4).
   * When present, the summary lists every part instead of the single code.
   */
  parts?: PriceComponent[];
};

/** A row's saved parts multiplied by how many of that row one line unit holds; null when the row has no clean parts. */
export function supplierCodeEntryParts(priceComponents: unknown, perLineUnit = 1): PriceComponent[] | null {
  const parts = readPriceComponents(priceComponents);
  if (parts.kind !== "parts") return null;
  const multiplier = Number.isFinite(perLineUnit) && perLineUnit > 0 ? perLineUnit : 1;
  return parts.parts.map((part) => ({ code: part.code, quantity: part.quantity * multiplier }));
}

function quantityText(value: number) {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}

/**
 * "Main 111 353 x 1, 111 641 x 3 | Accessory Cable tray 111 900". Parts quantities are multiplied by the line quantity
 * (the document quantity), so an order lists every unit to buy. Entries without parts keep their plain code.
 */
export function formatSupplierCodeSummary(entries: SupplierCodeEntry[], lineQuantity = 1) {
  const quantity = Number.isFinite(lineQuantity) && lineQuantity > 0 ? lineQuantity : 1;
  return entries
    .map((entry) => {
      const code = entry.parts?.length
        ? entry.parts.map((part) => `${part.code} x ${quantityText(part.quantity * quantity)}`).join(", ")
        : entry.code;
      return `${entry.label} ${code}`;
    })
    .join(" | ");
}

/** The summary shown on the document, or null when the line has no supplier code. */
export function supplierCodeSummaryText(entries: SupplierCodeEntry[] | null | undefined, lineQuantity = 1) {
  return entries?.length ? formatSupplierCodeSummary(entries, lineQuantity) : null;
}
