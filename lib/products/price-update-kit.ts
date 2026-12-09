import type { ProductTemplatePricingIdGaps } from "./product-template-form-smart-workspace";
import { LEGACY_BASE_MODEL_GROUP_ID } from "./base-model-pricing-groups";
import type {
  ProductTemplateDraft,
  ProductTemplateDraftPricedRow,
  ProductTemplateDraftPriceMatrix,
} from "./product-template-draft";
import { PRICE_UPDATE_KIT_PROMPT } from "./price-update-kit-prompt";

type KitOptions = {
  templateName: string | null;
  idGaps?: ProductTemplatePricingIdGaps;
};

const SIZE_WARNING_CHARACTERS = 1_000_000;
export const PRICE_UPDATE_KIT_FORM_NOTE = "Open this from a freshly opened, saved template so the copy matches what is saved. Unsaved edits in the form are included.";

function compactDimensions(dimensions: ProductTemplateDraftPricedRow["dimensions"]) {
  return dimensions?.rawText ? { rawText: dimensions.rawText } : undefined;
}

function compactRow(row: Omit<ProductTemplateDraftPricedRow, "price">) {
  return {
    id: row.id,
    label: row.label,
    displayName: row.displayName,
    dimensions: compactDimensions(row.dimensions),
    currency: row.currency,
    supplierCodes: row.supplierCodes.length ? row.supplierCodes : undefined,
    referenceCodes: row.referenceCodes.length ? row.referenceCodes : undefined,
  };
}

function compactMatrix(matrix: ProductTemplateDraftPriceMatrix) {
  const columns = matrix.columns.map(({ id, label }) => ({ id, label }));
  return {
    id: matrix.id,
    label: matrix.label,
    categoryLabel: matrix.categoryLabel,
    columns,
    rows: matrix.rows.map((row) => ({
      ...compactRow(row),
      prices: Object.fromEntries(columns.map(({ id }) => [id, row.prices[id] ?? null])),
      unavailableCategoryIds: row.unavailableCategoryIds,
      role: row.role,
    })),
  };
}

export function buildPriceUpdateKit(draft: ProductTemplateDraft, { templateName, idGaps }: KitOptions) {
  const { template, defaultCurrency, pricing, optionGroups } = draft;
  const compact = {
    version: 1,
    template: {
      templateName: template.templateName ?? templateName,
      templateCode: template.templateCode,
      itemCode: template.itemCode,
      supplierName: template.supplierName,
    },
    defaultCurrency,
    pricing: {
      workstationRows: pricing.workstationRows.map((row) => ({
        ...compactRow(row), groupId: row.groupId, groupLabel: row.groupLabel,
        price: row.price, additionalPrice: row.additionalPrice, layoutType: row.layoutType,
      })),
      baseModelRows: pricing.baseModelRows.map((row) => ({
        ...compactRow(row),
        ...(row.groupId === LEGACY_BASE_MODEL_GROUP_ID ? {} : { groupId: row.groupId, groupLabel: row.groupLabel }),
        price: row.price,
        role: row.role,
      })),
      // The finish editor can expose a modular group without any standard price cells.
      priceMatrices: pricing.priceMatrices.filter((matrix) => matrix.rows.length > 0 && matrix.columns.length > 0).map(compactMatrix),
      modularGroups: pricing.modularGroups.map((group) => ({
        id: group.id,
        label: group.label,
        defaultDimensions: compactDimensions(group.defaultDimensions),
        pricingMode: group.pricingMode,
        selectionFamily: group.selectionFamily,
        excludesBaseModels: group.excludesBaseModels,
        composition: group.composition,
        matrix: group.matrix ? compactMatrix(group.matrix) : undefined,
        directRows: group.directRows?.map((row) => ({ ...compactRow(row), price: row.price, role: row.role })),
      })),
    },
    optionGroups: optionGroups.map((group) => ({
      id: group.id,
      label: group.label,
      selection: group.selection,
      conditionalConfiguration: group.conditionalConfiguration,
      priceCategories: group.priceCategories?.map(({ id, label }) => ({ id, label })),
      items: group.items.map((item) => ({
        ...compactRow(item), price: item.price, prices: item.prices, role: item.role,
        unavailablePriceCategoryIds: item.unavailablePriceCategoryIds,
        compatibleTargets: item.compatibleTargets,
      })),
    })),
  };
  const json = JSON.stringify(compact);
  const modularMatrices = compact.pricing.modularGroups.flatMap((group) => group.matrix ? [group.matrix] : []);
  const matrices = [...compact.pricing.priceMatrices, ...modularMatrices];
  const matrixRows = matrices.flatMap((matrix) => matrix.rows);
  const directRowCount = compact.pricing.modularGroups.reduce((count, group) => count + (group.directRows?.length ?? 0), 0);
  const items = compact.optionGroups.flatMap((group) => group.items);
  const workstationCount = compact.pricing.workstationRows.length;
  const scalarCount = compact.pricing.baseModelRows.length + directRowCount + items.length;
  const stats = {
    matrices: matrices.length,
    rows: matrixRows.length + workstationCount + scalarCount,
    priceCells: matrixRows.reduce((count, row) => count + Object.keys(row.prices).length, 0) +
      workstationCount * 2 + scalarCount + items.reduce((count, item) => count + Object.keys(item.prices ?? {}).length, 0),
    accessoryItems: items.length,
    characters: json.length,
  };

  const warnings = [PRICE_UPDATE_KIT_FORM_NOTE];
  if (idGaps?.rows) warnings.push(`${idGaps.rows} ${idGaps.rows === 1 ? "row has" : "rows have"} no saved id; matching may fail. Save the template once or re-import it before using this kit.`);
  if (idGaps?.groups) warnings.push(`${idGaps.groups} ${idGaps.groups === 1 ? "group has" : "groups have"} no saved id; matching may fail. Save the template once or re-import it before using this kit.`);
  if (idGaps?.derivedModularMatrices) warnings.push("Modular matrix IDs are derived from their group IDs. Keep both IDs as copied.");
  if (stats.characters > SIZE_WARNING_CHARACTERS) {
    warnings.push("This JSON exceeds 1,000,000 characters. Prices Only accepts up to 1.5 MB, and the AI may have a lower limit.");
  }
  return { json, text: `${PRICE_UPDATE_KIT_PROMPT}\n\nCURRENT_TEMPLATE_JSON:\n${json}`, stats, warnings };
}
