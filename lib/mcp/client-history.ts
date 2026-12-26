import type { SupabaseClient } from "@supabase/supabase-js";
import { parseLineConfigurationRecipe } from "../products/saved-setups/line-recipe";
import { restorePlainState, type SavedSetupPlainState } from "../products/saved-setups/recipe";
import { readLineDiscount, historySearchPattern } from "../quotations/client-history/client-history";
import type { QuotePickDiscount } from "../products/quote-picks-draft";
import type { PickInput } from "./quote-picks";

/**
 * Client history for Claude (read only). The app keeps, per client, every item quoted to them once a quotation leaves Draft
 * (client_quote_history, written only by a database trigger). Claude reads it before quoting an existing client and offers
 * those items again: configured items come back as a ready pick (same recipe, today's price, the old discount); manual items
 * come back by history_id with their old price, discount and picture.
 */
const PAGE = 30;
const COLUMNS = "id,client_id,kind,template_id,item_name,brand,item_code,spec_short,unit_label,qty,currency,last_unit_price,list_unit_price,discount_type,discount_value,line_recipe,picture_ref,last_quotation_no,quoted_at";

type HistoryRow = {
  id: string; client_id: string; kind: string; template_id: string | null; item_name: string; brand: string | null; item_code: string | null;
  spec_short: string | null; unit_label: string | null; qty: number | string | null; currency: string; last_unit_price: number | string;
  list_unit_price: number | string | null; discount_type: string | null; discount_value: number | string | null; line_recipe: unknown;
  picture_ref: string | null; last_quotation_no: string | null; quoted_at: string;
};

const positive = (value: unknown) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : null; };
const counts = (value: Record<string, number> | undefined) => Object.fromEntries(Object.entries(value ?? {}).filter(([, qty]) => Number.isInteger(qty) && qty > 0));

/**
 * A stored configuration (the line's recipe) as the same choice ids price_quote_item and save_quote_picks_draft take.
 * Choices the picks route cannot carry are listed in not_carried, so Claude can tell the person to set them in the builder.
 */
export function pickFromRecipeState(state: SavedSetupPlainState): { pick: Omit<PickInput, "qty">; not_carried: string[] } {
  const notCarried: string[] = [];
  if (state.systemRowId) notCarried.push("system choice");
  if (state.componentOptionSelections && Object.keys(state.componentOptionSelections).length) notCarried.push("component options");
  if (state.componentAccessoryQuantities && Object.values(state.componentAccessoryQuantities).some((qty) => qty > 0)) notCarried.push("component accessories");
  if (state.workstationLayout || (state.additionalClusterQuantity ?? 0) > 0) notCarried.push("workstation layout");
  if (state.specificationEdited && state.editedSpecification) notCarried.push("hand-edited specification");
  if (state.dimensionOverride) notCarried.push("dimension text");
  if (state.selectedImage) notCarried.push("chosen image");

  const linkIds: string[] = [];
  const linked = new Map<string, NonNullable<PickInput["linked"]>[number]>();
  for (const [key, selection] of Object.entries(state.linkedSelections ?? {})) {
    const linkId = key.split(":")[0];
    if (!linkId) continue;
    const qty = Number.isInteger(selection.quantity) && (selection.quantity ?? 0) > 0 ? selection.quantity as number : 1;
    const current = linked.get(linkId);
    if (!current) {
      linkIds.push(linkId);
      linked.set(linkId, {
        link_id: linkId, qty,
        ...(selection.variantRowId ? { variant_row_id: selection.variantRowId } : {}),
        ...(selection.categoryId ? { category_row_id: selection.categoryId } : {}),
        ...(selection.fabricCategory ? { price_column: selection.fabricCategory } : {}),
        accessory_quantities: counts(selection.accessoryQuantities),
      });
    } else {
      current.qty += qty;
      for (const [id, amount] of Object.entries(counts(selection.accessoryQuantities))) current.accessory_quantities = { ...current.accessory_quantities, [id]: (current.accessory_quantities?.[id] ?? 0) + amount };
    }
    if (selection.finishes?.length) notCarried.push("linked product finishes");
  }
  const finishes = (state.finishes ?? []).flatMap((finish) => {
    const linkId = finish.product_template_material_group_id;
    const materialId = finish.brand_material_id;
    return typeof linkId === "string" && typeof materialId === "string" ? [{ link_id: linkId, material_id: materialId }] : [];
  });
  if ((state.finishes ?? []).length > finishes.length) notCarried.push("finishes not from the product's linked groups");
  return {
    pick: {
      template_id: state.templateId,
      ...(state.variantRowId ? { variant_row_id: state.variantRowId } : {}),
      ...(state.categoryRowId ? { category_row_id: state.categoryRowId } : {}),
      ...(state.fabricCategory ? { price_column: state.fabricCategory } : {}),
      ...(state.workstationSizeId ? { workstation_size_id: state.workstationSizeId } : {}),
      ...(Object.keys(counts(state.modularQuantities)).length ? { modular_quantities: counts(state.modularQuantities) } : {}),
      ...(Object.keys(counts(state.pricingAccessoryQuantities)).length ? { accessory_quantities: counts(state.pricingAccessoryQuantities) } : {}),
      ...(linkIds.length ? { linked: linkIds.map((id) => {
        const { accessory_quantities: accessories, ...link } = linked.get(id)!;
        return Object.keys(accessories ?? {}).length ? { ...link, accessory_quantities: accessories } : link;
      }) } : {}),
      ...(finishes.length ? { finishes: finishes.slice(0, 10) } : {}),
    },
    not_carried: [...new Set(notCarried)],
  };
}

/** The old line discount, when the history row has one. */
export function historyDiscount(row: Pick<HistoryRow, "list_unit_price" | "discount_type" | "discount_value">): QuotePickDiscount | null {
  const discount = readLineDiscount(row.list_unit_price, row.discount_type, row.discount_value);
  return discount.discountType && discount.discountValue ? { type: discount.discountType, value: discount.discountValue } : null;
}

async function resolveClient(client: SupabaseClient, args: { client_id?: string; quotation_id?: string; quotation_no?: string }) {
  if (args.client_id) {
    const { data } = await client.from("clients").select("id,company_name").eq("id", args.client_id).maybeSingle<{ id: string; company_name: string | null }>();
    if (!data) throw new Error("That client is not visible to you. Use find_clients.");
    return { id: data.id, name: data.company_name };
  }
  let query = client.from("quotations").select("client_id,quotation_no").eq("is_active", true);
  if (args.quotation_id) query = query.eq("id", args.quotation_id);
  else if (args.quotation_no?.trim()) query = query.ilike("quotation_no", args.quotation_no.trim());
  else throw new Error("Give client_id (find_clients), quotation_id or quotation_no.");
  const { data } = await query.limit(2);
  const rows = (data ?? []) as Array<{ client_id: string | null; quotation_no: string | null }>;
  if (rows.length !== 1 || !rows[0].client_id) throw new Error("No single quotation with a client matches. Check the quotation number.");
  const { data: row } = await client.from("clients").select("id,company_name").eq("id", rows[0].client_id).maybeSingle<{ id: string; company_name: string | null }>();
  return { id: rows[0].client_id, name: row?.company_name ?? null };
}

export async function getClientHistory(client: SupabaseClient, args: { client_id?: string; quotation_id?: string; quotation_no?: string; search?: string; kind?: "configured" | "library" | "custom"; offset?: number }) {
  const owner = await resolveClient(client, args);
  const offset = args.offset ?? 0;
  let query = client.from("client_quote_history").select(COLUMNS, { count: "exact" }).eq("client_id", owner.id)
    .order("quoted_at", { ascending: false }).order("id").range(offset, offset + PAGE - 1);
  if (args.kind) query = query.eq("kind", args.kind);
  const pattern = historySearchPattern(args.search);
  if (pattern) query = query.or(`item_name.ilike."${pattern}",brand.ilike."${pattern}",item_code.ilike."${pattern}"`);
  const { data, error, count } = await query;
  if (error) throw new Error("Could not read the client history. Only sales roles can use it.");
  const rows = (data ?? []) as unknown as HistoryRow[];
  const templateIds = [...new Set(rows.map((row) => row.template_id).filter((value): value is string => Boolean(value)))];
  const { data: templates } = templateIds.length ? await client.from("product_templates").select("id,is_active,lifecycle_status").in("id", templateIds) : { data: [] };
  const active = new Set(((templates ?? []) as Array<{ id: string; is_active: boolean | null; lifecycle_status: string | null }>).filter((row) => row.is_active !== false && row.lifecycle_status !== "archived").map((row) => row.id));
  const total = count ?? rows.length;
  return {
    client: owner.name,
    client_id: owner.id,
    total,
    offset,
    next_offset: offset + PAGE < total ? offset + PAGE : null,
    how_to_use: "These items were quoted to this client before (recorded when a quotation left Draft). Ask the person which to use again, or whether they want new products. Configured and library items: put `pick` (add qty) into save_quote_picks_draft items, with `discount` as the item's discount; the app prices them at TODAY's price. Manual (custom) items: put history_id into a section's history list in save_quote_picks_draft (new or draft quotation), or use preview_quotation_edit with type add_from_history on an existing quotation; they keep the old price, discount and picture. Say when today's price differs from last_unit_price.",
    items: rows.map((row) => {
      const discount = historyDiscount(row);
      const base = {
        history_id: row.id,
        kind: row.kind,
        name: row.item_name,
        brand: row.brand,
        code: row.item_code,
        specification: row.spec_short ? row.spec_short.slice(0, 400) : null,
        last_qty: positive(row.qty),
        unit: row.unit_label,
        currency: row.currency,
        last_unit_price: Number(row.last_unit_price),
        list_unit_price: positive(row.list_unit_price),
        discount,
        last_quotation: row.last_quotation_no,
        last_quoted: row.quoted_at?.slice(0, 10) ?? null,
      };
      if (row.kind === "custom") return { ...base, has_picture: Boolean(row.picture_ref) };
      if (!row.template_id || !active.has(row.template_id)) return { ...base, product_available: false };
      if (row.kind === "configured") {
        const parsed = parseLineConfigurationRecipe(row.line_recipe, row.template_id);
        if (parsed) {
          const rebuilt = pickFromRecipeState(restorePlainState(parsed.recipe, parsed.spec_overrides));
          return { ...base, pick: { ...rebuilt.pick, ...(discount ? { discount } : {}), history_id: row.id }, ...(rebuilt.not_carried.length ? { not_carried: rebuilt.not_carried } : {}) };
        }
      }
      return { ...base, template_id: row.template_id, pick: null, note: "Only the product is known (no saved recipe). Open it with get_product_template and pick the choices again." };
    }),
  };
}
