import { LEGACY_BASE_MODEL_GROUP_ID } from "./base-model-pricing-groups";
import { MODULAR_GROUP_PRICING_TYPE, MODULAR_ITEM_PRICING_TYPE, MODULAR_META_PRICING_TYPE } from "./modular-pricing";
import { parseNullablePricingNumber } from "./nullable-pricing";
import { LEGACY_WORKSTATION_GROUP_ID } from "./workstation-pricing-groups";

const pricingFields = [
  "desking_size_pricing", "variant_pricing", "category_pricing", "accessory_pricing",
] as const;

export const pricesOnlySnapshotColumns = ["currency", ...pricingFields].join(",");
export type PricesOnlySavedPrices = Partial<Record<typeof pricingFields[number], unknown>> & { currency?: string | null };

type PricingField = typeof pricingFields[number];
type JsonRow = Record<string, unknown>;
type PriceCell = {
  source_table: `product_templates.${PricingField}`;
  source_record_id: string;
  price_field: string;
  currency: string | null;
};
type SavedCell = PriceCell & { price: number | null };

const text = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : null;
const records = (value: unknown): JsonRow[] => Array.isArray(value)
  ? value.filter((item): item is JsonRow => Boolean(item) && typeof item === "object" && !Array.isArray(item))
  : [];
const dataMap = (value: unknown): JsonRow => value && typeof value === "object" && !Array.isArray(value) ? value as JsonRow : {};

const legacyGroup: Record<PricingField, string> = {
  desking_size_pricing: LEGACY_WORKSTATION_GROUP_ID,
  variant_pricing: LEGACY_BASE_MODEL_GROUP_ID,
  category_pricing: "finish-category-pricing",
  accessory_pricing: "accessories",
};

function scalarFields(field: PricingField, modular: boolean, group: JsonRow) {
  if (field === "desking_size_pricing") return ["default_price", "additional_price"];
  if (field !== "category_pricing") return ["price"];
  return modular && group.modular_pricing_mode === "direct" ? ["price"] : [];
}

function categoryIds(group: JsonRow, row: JsonRow) {
  const declared = Array.isArray(group.price_categories) ? group.price_categories : [];
  const columns = records(group.price_columns);
  return new Set([
    ...columns.map((column) => text(column.id)),
    ...declared.map((category) => text(category) ?? text(dataMap(category).id)),
    ...Object.keys(dataMap(row.prices)),
  ]);
}

function savedPriceCells(snapshot: PricesOnlySavedPrices) {
  const cells = new Map<string, SavedCell>();
  let missingIds = 0;
  for (const field of pricingFields) {
    for (const group of records(snapshot[field])) {
      if (field === "category_pricing" && group.pricing_type === MODULAR_META_PRICING_TYPE) continue;
      const grouped = Array.isArray(group.items);
      const modular = field === "category_pricing" && (
        group.pricing_type === MODULAR_GROUP_PRICING_TYPE || group.pricing_type === MODULAR_ITEM_PRICING_TYPE
      );
      const groupId = grouped ? text(group.id) : modular ? "modular-group-default" : legacyGroup[field];
      for (const row of grouped ? records(group.items) : [group]) {
        const rowId = text(row.id);
        if (!rowId || !groupId) {
          missingIds++;
          continue;
        }
        const sourceTable = `product_templates.${field}` as const;
        const recordId = JSON.stringify(modular ? ["modular", groupId, rowId] : [groupId, rowId]);
        const currency = text(row.currency) ?? text(snapshot.currency);
        const add = (priceField: string, value: unknown) => {
          const key = JSON.stringify([sourceTable, recordId, priceField]);
          if (cells.has(key)) throw new Error(`Ambiguous saved price cell in ${sourceTable}, ${recordId}, ${priceField}`);
          cells.set(key, { source_table: sourceTable, source_record_id: recordId, price_field: priceField, currency, price: parseNullablePricingNumber(value) });
        };
        const scalar = scalarFields(field, modular, group);
        for (const priceField of scalar) add(priceField, row[priceField]);
        if (field === "accessory_pricing" || (field === "category_pricing" && scalar.length === 0)) {
          const prices = dataMap(row.prices);
          for (const category of categoryIds(group, row)) {
            if (category) add(`prices.${category}`, Object.hasOwn(prices, category) ? prices[category] : category === "price" && field === "category_pricing" ? row.price : null);
          }
        }
      }
    }
  }
  return { cells, missingIds };
}

export function changedTemplatePriceCells(before: PricesOnlySavedPrices, after: PricesOnlySavedPrices) {
  const previous = savedPriceCells(before);
  const saved = savedPriceCells(after);
  const changes = [...saved.cells].flatMap(([key, { price, ...cell }]) => {
    const prior = previous.cells.get(key);
    // Prices Only changes existing cells. Added or removed rows and categories are structural edits.
    return prior && prior.price !== price ? [{ ...cell, old_price: prior.price, new_price: price }] : [];
  });
  return { changes, missingIds: previous.missingIds + saved.missingIds };
}

export function formatPriceHistoryAmounts(oldPrice: number | null, newPrice: number | null, format: (price: number) => string) {
  return {
    old: oldPrice === null ? "Was empty" : format(oldPrice),
    new: newPrice === null ? "Empty" : format(newPrice),
  };
}
