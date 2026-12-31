import type { SupabaseClient } from "@supabase/supabase-js";
import { simulateConfiguration, type SimulationLinkedChoice, type SimulationLink, type SimulationSelection, type SimulationTemplate, type SimulationTick } from "../products/configuration-simulation";
import { priceRecipe, type GalleryPriceComponent, type GalleryPriceLink, type GalleryPriceTemplate } from "../products/gallery/gallery-price";
import { applyChangesToSavedPricing } from "../products/template-changes-simulation";
import { templateChangesPayload } from "../products/template-change-patches";
import type { ConfigurationPriceComponent } from "../products/configuration-price";
import { linkedRecipeSelections, priceColumnId } from "./quote-picks";
import { savedWorkspace } from "./prices";
import { groupOfRow } from "../products/quote-picks-draft";

/**
 * simulate_configuration (read only): the configurator's own logic for one product and one set of choices,
 * optionally with a pending "changes" draft applied in memory. Nothing is saved.
 */
const TEMPLATE_COLUMNS = "id,brand_id,template_name,is_active,lifecycle_status,currency,default_unit_price,pricing_version,variant_pricing,category_pricing,accessory_pricing,desking_size_pricing";

export type SimulateArgs = SimulationSelection & {
  template_id: string;
  draft_id?: string;
  ticks?: SimulationTick[];
  linked?: SimulationLinkedChoice[];
};

async function readDraft(client: SupabaseClient, draftId: string, templateId: string) {
  const { data, error } = await client.from("mcp_drafts").select("id,kind,status,title,payload,target_record_id").eq("id", draftId).maybeSingle();
  if (error) { console.error("[mcp] read failed", { what: "simulate draft", code: error.code }); throw new Error("Could not read the draft."); }
  if (!data || data.kind !== "template_update") throw new Error("Draft not found, or it is not one of your template update drafts.");
  if (data.target_record_id !== templateId) throw new Error("This draft is for another product.");
  if (data.status !== "pending") throw new Error("This draft is no longer pending, so the saved product already shows what it did. Simulate without draft_id.");
  const changes = templateChangesPayload(data.payload);
  if (!changes) throw new Error("This draft holds a whole product JSON; simulate works on drafts of small changes (edit_template_update_draft). Simulate after the person saves it, or use check_template_update_json.");
  return { id: data.id as string, title: data.title as string, patches: changes.patches };
}

export async function simulateConfigurationTool(client: SupabaseClient, args: SimulateArgs) {
  const [{ data: template }, { data: components }, { data: links }] = await Promise.all([
    client.from("product_templates").select(TEMPLATE_COLUMNS).eq("id", args.template_id).maybeSingle(),
    client.from("product_components").select("id,template_id,component_name,option_type,component_group,qty,unit_price,currency,calculation_data,is_default_selected,sort_order").eq("template_id", args.template_id).eq("is_active", true),
    client.from("product_template_linked_families").select("id,parent_template_id,linked_template_id,label,is_required,allow_multiple,add_to_parent_price,default_qty,default_accessories").eq("parent_template_id", args.template_id).eq("is_active", true).order("sort_order"),
  ]);
  if (!template) throw new Error("No product with that id is visible to you.");
  let product = template as unknown as SimulationTemplate & GalleryPriceTemplate;
  let draft: { draft_id: string; title: string; used: string[]; left_out?: string[] } | null = null;
  if (args.draft_id) {
    const pending = await readDraft(client, args.draft_id, args.template_id);
    const { workspace } = await savedWorkspace(client, args.template_id);
    const applied = applyChangesToSavedPricing(product, workspace, pending.patches);
    product = { ...product, ...applied.pricing } as typeof product;
    draft = { draft_id: pending.id, title: pending.title, used: applied.used, ...(applied.leftOut.length ? { left_out: applied.leftOut } : {}) };
  }
  const linkRows = (links ?? []) as Array<SimulationLink & GalleryPriceLink>;
  const childIds = [...new Set(linkRows.map((link) => link.linked_template_id))];
  const { data: children } = childIds.length ? await client.from("product_templates").select(TEMPLATE_COLUMNS).in("id", childIds) : { data: [] };
  const linkedTemplates = new Map(((children ?? []) as unknown as Array<SimulationTemplate & GalleryPriceTemplate>).map((child) => [child.id, child]));
  const linked = (args.linked ?? []).map((choice) => {
    const child = linkedTemplates.get(linkRows.find((link) => link.id === choice.link_id)?.linked_template_id ?? "");
    return choice.price_column && child ? { ...choice, price_column: priceColumnId(child.category_pricing, choice.price_column) } : choice;
  });
  const priceColumn = args.price_column ? priceColumnId(product.category_pricing, args.price_column) : undefined;
  const result = simulateConfiguration({
    template: product,
    components: (components ?? []) as unknown as ConfigurationPriceComponent[],
    links: linkRows,
    linkedTemplates,
    selection: { ...args, price_column: priceColumn },
    ticks: args.ticks,
    linked,
  });

  // The quotation's own price check (the Product Gallery mirror of the add-to-quotation action) for the same choices.
  const categoryGroup = args.category_row_id ? groupOfRow(product.category_pricing, args.category_row_id) : undefined;
  const recipe = {
    recipe_version: 1,
    template_id: args.template_id,
    selections: {
      ...(args.variant_row_id ? { variant_row_id: args.variant_row_id } : {}),
      ...(args.category_row_id ? { category_row_id: args.category_row_id, ...(categoryGroup ? { category_group_id: categoryGroup } : {}) } : {}),
      ...(result.selection.price_column ? { fabric_category: result.selection.price_column } : {}),
      ...(args.workstation_size_id ? { workstation_size_id: args.workstation_size_id } : {}),
      ...(args.system_row_id ? { system_row_id: args.system_row_id, system_quantity: args.system_quantity ?? 1 } : {}),
      modular_quantities: args.modular_quantities ?? {}, pricing_accessory_quantities: result.accessory_quantities, component_accessory_quantities: {},
      skipped_accessory_group_ids: [], required_overrides: {}, component_option_selections: {}, accessory_category_choices: {},
    },
    finishes: [], selected_image: null, linked: { instances: {}, selections: linkedRecipeSelections(linked) },
  };
  const serverPrice = draft ? null : priceRecipe(product, recipe, {
    components: (components ?? []) as unknown as GalleryPriceComponent[],
    links: linkRows,
    linkedTemplates,
  });
  const { accessory_quantities: _quantities, ...shown } = result;
  void _quantities;
  return {
    template_id: args.template_id,
    name: product.template_name,
    ...(draft ? { draft } : {}),
    ...shown,
    quotation_price_check: serverPrice
      ? serverPrice.status === "priced"
        ? { status: "priced", totals: serverPrice.sourceTotals, ...(serverPrice.warnings?.length ? { warnings: serverPrice.warnings } : {}) }
        : { status: "would not add", reason: serverPrice.reason, ...(serverPrice.problems?.length ? { problems: serverPrice.problems } : {}) }
      : "Not run with a draft: the quotation prices the saved product.",
    not_simulated: "Exchange rates, announced price changes, finishes, accessory price category picks and workstation component add-ons are not part of this check. Saves nothing.",
  };
}
