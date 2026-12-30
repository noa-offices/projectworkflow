// Universal Lockers (LAS MOBILI) as saved on 30 Dec 2026, cut down to the parts the tests use, with the door
// rules of the changes draft that locked the door quantity: fixed_quantity 1-4 per locker, scaled by locker qty.
const locker = (id: string, compartments: number, price: number) => ({ id, price, prices: {}, currency: "EUR", is_active: true, sort_order: compartments - 1, display_name: `Locker ${compartments} Compartment${compartments > 1 ? "s" : ""}`, pricing_type: "modular_item", variant_name: `Locker ${compartments}`, supplier_price_list_code: `1AG 48${compartments}` });
const doorRule = (rowId: string, quantity: number, extra: Record<string, unknown> = { fixed_quantity: quantity, scale_with_target_quantity: true }) =>
  ({ target: { kind: "modular", row_id: rowId, group_id: "lockers" }, visible: true, required: false, ...extra });

export function lockersTemplate(doorRules: "fixed" | "suggested" = "fixed") {
  const rule = (rowId: string, quantity: number) => doorRule(rowId, quantity, doorRules === "fixed" ? { fixed_quantity: quantity, scale_with_target_quantity: true } : { suggested_quantity: quantity });
  return {
    id: "39631be2-818d-4e95-8c25-e309351ff45d", brand_id: "las", template_name: "Universal Lockers", currency: "EUR", default_unit_price: 0,
    is_active: true, lifecycle_status: "active",
    variant_pricing: [],
    category_pricing: [{ id: "lockers", items: [locker("l481", 1, 62), locker("l482", 2, 102), locker("l483", 3, 144), locker("l484", 4, 180)], is_active: true, group_name: "Lockers", sort_order: 0, pricing_type: "modular_group", price_categories: [], modular_pricing_mode: "direct" }],
    accessory_pricing: [
      { id: "doors", is_active: true, group_name: "Locker Doors (1 per compartment)", sort_order: 0, group_is_required: false,
        items: [
          { id: "a548", price: 30, currency: "EUR", is_active: true, item_name: "Door with mechanical lock", sort_order: 0, supplier_price_list_code: "1AG 548" },
          { id: "a549", price: 82, currency: "EUR", is_active: true, item_name: "Door with combination lock", sort_order: 1, supplier_price_list_code: "1AG 549" },
        ],
        conditional_configuration: { role: "accessory", selection: "unrestricted", applicability: [rule("l481", 1), rule("l482", 2), rule("l483", 3), rule("l484", 4)] } },
      { id: "keys", is_active: true, group_name: "Keys and Cards", sort_order: 1, group_is_required: false,
        items: [{ id: "a499", price: 26, currency: "EUR", is_active: true, item_name: "Master key kit - mechanical lock", sort_order: 0, supplier_price_list_code: "1AG 499" }],
        conditional_configuration: { role: "accessory", selection: "choose_multiple", applicability: [] } },
    ],
    desking_size_pricing: [],
  };
}
