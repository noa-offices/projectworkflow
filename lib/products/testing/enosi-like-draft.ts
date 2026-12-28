/** Test fixture shaped like the "Enosi" desk draft (made-up codes and prices). */
// Shape of the "Enosi" desk draft: price matrices with two leg-finish columns, desk rows named
// "for Service Unit", and accessory rules that point at those matrix rows.
const deskRow = (id: string, label: string, painted: number, chromed: number) => ({
  id, label, displayName: label, currency: "EUR", dimensions: null, specification: `${label}.`,
  supplierCodes: [`156 ${id.slice(-3)}`], referenceCodes: [], prices: { "painted-legs": painted, "chromed-legs": chromed },
});
const columns = [{ id: "painted-legs", label: "Painted Legs" }, { id: "chromed-legs", label: "Chromed Legs" }];
const item = (id: string, label: string, price: number) => ({ id, label, displayName: label, price, currency: "EUR", dimensions: null, specification: `${label}.`, supplierCodes: [`156 ${id}`], referenceCodes: [] });
const rule = (groupId: string, rowId: string, extra: Record<string, unknown> = {}) => ({ target: { kind: "price_matrix", group_id: groupId, row_id: rowId }, visible: true, required: false, ...extra });

export function enosiLikeJson(overrides: { serviceUnitTargetRow?: string } = {}) {
  return JSON.stringify({
    version: 1,
    defaultCurrency: "EUR",
    template: { templateName: "Desk family", templateCode: null, itemCode: "156", internalSelectionName: null, description: null, specification: "Executive desk.", origin: null, supplierName: null, dimensions: null, supplierCodes: [], referenceCodes: [] },
    subCategories: ["Executive Desk"],
    pricing: {
      workstationRows: [], baseModelRows: [], modularGroups: [],
      priceMatrices: [
        { id: "foil", label: "Desk - Foil Top", columns, rows: [deskRow("desk-303", "Executive Desk - Foil Top - W1800 mm", 1187, 1419), deskRow("desk-313", "Executive Desk for Service Unit - 1 Short Leg - Foil Top - W1800 mm", 1148, 1340)] },
        { id: "glass", label: "Desk - Glass Top", columns, rows: [deskRow("desk-401", "Executive Desk - Glass Top - W1800 mm", 1500, 1700), deskRow("desk-405", "Executive Desk for Service Unit - 1 Short Leg - Glass Top - W1800 mm", 1450, 1650)] },
      ],
    },
    optionGroups: [
      {
        id: "service-units", label: "Service Unit - Required for Short-Leg Desks",
        selection: { mode: "required_choose_at_least_one", minSelections: 1, maxSelections: null, defaultItemIds: [] },
        conditionalConfiguration: { role: "companion", selection: "exactly_one", applicability: [
          rule("foil", overrides.serviceUnitTargetRow ?? "desk-313", { required: true, fixed_quantity: 1, allowed_item_ids: ["223"] }),
          rule("glass", "desk-405", { required: true, fixed_quantity: 1, allowed_item_ids: ["223"] }),
        ] },
        items: [item("223", "Service Unit on Adjustable Feet - W1225 mm", 1063)],
      },
      {
        id: "modesty", label: "Modesty Panel",
        selection: { mode: "optional", minSelections: 0, maxSelections: 1, defaultItemIds: [] },
        conditionalConfiguration: { role: "conditional_option", selection: "exactly_one", applicability: [rule("foil", "desk-303"), rule("glass", "desk-401")] },
        items: [item("501", "Modesty Panel - W1800 mm", 210)],
      },
      { id: "cable", label: "Cable Management", selection: { mode: "optional", minSelections: 0, maxSelections: null, defaultItemIds: [] }, items: [item("601", "Cable Tray", 95)] },
    ],
    materialSuggestions: [], linkedFamilySuggestions: [], extractionWarnings: [], confidence: 0.9, sources: [],
  });
}

