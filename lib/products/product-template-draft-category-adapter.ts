import type { ProductTemplateDraft } from "./product-template-draft";
import { pricingColumns, PricingColumnIdentityError } from "./pricing-category-columns";
import { routeDraftPriceMatrices, type DraftPriceMatrixRoute } from "./product-template-draft-pricing-routing";
export function mapDraftPriceMatricesToCategoryGroups(draft: ProductTemplateDraft, matrixRouting: Record<string, DraftPriceMatrixRoute["kind"]> = {}) {
  const routing = routeDraftPriceMatrices(draft, matrixRouting);
  const warnings: string[] = [...routing.warnings];
  const groups = routing.routes.filter((route) => route.kind === "category_matrix").map((route) => route.matrix).filter((matrix) => {
    const modular = /modular/i.test(matrix.label ?? ""); if (modular) warnings.push(`Price matrix '${matrix.label ?? matrix.id}' was not applied to Finish / Category Pricing because it appears to belong to Modular Pricing.`); return !modular;
  }).map((matrix, groupIndex) => {
    const columns = matrix.columns.map((column) => column.id);
    const priceColumns = (() => {
      try { return pricingColumns({ price_columns: matrix.columns.map((column) => ({ id: column.id, label: column.label ?? column.id, ...(column.dimensionCode ? { dimension_code: column.dimensionCode } : {}) })) }); }
      catch (error) { throw error instanceof PricingColumnIdentityError ? new PricingColumnIdentityError(`${matrix.label ?? matrix.id}: ${error.message}`) : error; } // name the group so the issue can link to it
    })();
    return { id: matrix.id, group_name: matrix.label ?? matrix.id, price_categories: columns, price_columns: priceColumns, is_active: matrix.isActive !== false, sort_order: groupIndex, items: matrix.rows.map((row, index) => { const codes = [...row.supplierCodes, ...row.referenceCodes]; if (codes.length > 1) warnings.push(`Finish row '${row.label ?? row.id}' contains additional supplier codes that were not mapped automatically.`); const dimension = row.dimensions; const text = dimension?.rawText ?? [dimension?.width, dimension?.depth, dimension?.height].filter((value) => value !== null && value !== undefined).join(" × ") + (dimension?.unit ? ` ${dimension.unit}` : ""); return { id: row.id, variant_name: row.label ?? row.id, display_name: row.displayName ?? "", supplier_price_list_code: codes[0] ?? "", dimension: text, currency: row.currency ?? undefined, specification: row.specification ?? "", prices: Object.fromEntries(matrix.columns.map((column) => [column.id, row.prices[column.id]])), is_active: row.isActive !== false, sort_order: index }; }) };
  });
  groups.forEach((group) => draft.pricing.priceMatrices.find((matrix) => matrix.id === group.id)?.rows.forEach((row, index) => {
    if (row.importantRequirements?.length) Object.assign(group.items[index], { importantRequirements: row.importantRequirements });
  }));
  return {
    groups: groups.map((group) => {
      const matrix = draft.pricing.priceMatrices.find((item) => item.id === group.id);
      return !matrix ? { ...group, items: group.items.map((item) => ({ ...item, unavailable_categories: [] as string[] })) } : {
        ...group,
        ...(matrix.categoryLabel ? { category_label: matrix.categoryLabel } : {}),
        items: group.items.map((item, index) => ({
          ...item,
          unavailable_categories: (matrix.rows[index]?.unavailableCategoryIds ?? []).flatMap((id) => {
            const columnIndex = matrix.columns.findIndex((column) => column.id === id);
            return columnIndex < 0 ? [] : [group.price_categories[columnIndex]];
          }),
        })),
      };
    }),
    warnings,
  };
}
