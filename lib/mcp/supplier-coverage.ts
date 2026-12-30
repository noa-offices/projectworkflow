import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { coverageChoices } from "../products/supplier-coverage-popup";
import { supplierRows, supplierSourceDefinitionsForBrand } from "../products/supplier-price-repository";

/**
 * Supplier coverage through the connector: which Supplier source (price list definition) covers which product of a brand, and
 * adding products to one source, as the "Add to Supplier source" popup and the Supplier coverage screen do. Reading is free;
 * adding needs a preview shown in chat and the person's yes there. Same roles as those screens (approver); the database checks again.
 * Nothing here changes a price, a price line link or a quotation.
 */
export const MAX_COVERAGE_ADD = 50;

type Definition = { id: string; brand_id: string; name: string; is_active: boolean };
type Family = { definition_id: string; template_id: string };
type Template = { id: string; template_name: string | null; brand_id: string; is_active: boolean };

async function brandState(client: SupabaseClient, brandId: string) {
  const [definitions, templates] = await Promise.all([
    supplierRows<Definition>(client, "supplier_source_definitions", "id,brand_id,name,is_active", { brand_id: brandId }, "name"),
    supplierRows<Template>(client, "product_templates", "id,template_name,brand_id,is_active", { brand_id: brandId, is_active: true }, "template_name"),
  ]);
  const active = definitions.filter((definition) => definition.is_active);
  const families: Family[] = [];
  for (const definition of active) families.push(...await supplierRows<Family>(client, "supplier_source_definition_families", "definition_id,template_id", { definition_id: definition.id }, "template_id"));
  return { active, templates, families };
}

const templateOf = async (client: SupabaseClient, templateId: string) => {
  const template = (await supplierRows<Template>(client, "product_templates", "id,template_name,brand_id,is_active", { id: templateId })).at(0);
  if (!template) throw new Error("Product not found.");
  return template;
};

export async function getSupplierCoverage(client: SupabaseClient, args: { brand_id?: string; template_id?: string; offset?: number }) {
  if (!args.brand_id && !args.template_id) throw new Error("Give brand_id or template_id.");
  const template = args.template_id ? await templateOf(client, args.template_id) : null;
  const brandId = template?.brand_id ?? args.brand_id!;
  const [{ active, templates, families }, summaries] = await Promise.all([brandState(client, brandId), supplierSourceDefinitionsForBrand(client, brandId)]);
  const names = new Map(templates.map((item) => [item.id, item.template_name ?? item.id]));
  const covered = new Map<string, string[]>();
  for (const family of families) covered.set(family.template_id, [...(covered.get(family.template_id) ?? []), family.definition_id]);
  const sourceName = new Map(active.map((definition) => [definition.id, definition.name]));
  const uncovered = templates.filter((item) => !covered.has(item.id));
  const offset = args.offset ?? 0;
  return {
    ...(template ? { product: template.template_name, template_id: template.id, covered_by: (covered.get(template.id) ?? []).map((id) => ({ definition_id: id, name: sourceName.get(id) })), ...(template.is_active ? {} : { note: "This product is inactive, so it can't be added to a Supplier source." }) } : {}),
    // The popup's own list: active sources by name, with their product count and latest imported price list.
    supplier_sources: coverageChoices(summaries).map((choice) => ({ definition_id: choice.id, name: choice.name, detail: choice.detail })),
    conflicts: [...covered].filter(([, owners]) => owners.length > 1).map(([id, owners]) => ({ product: names.get(id) ?? id, template_id: id, sources: owners.map((owner) => sourceName.get(owner)) })),
    uncovered_total: uncovered.length,
    uncovered_products: uncovered.slice(offset, offset + 40).map((item) => ({ template_id: item.id, product: item.template_name })),
    next_offset: offset + 40 < uncovered.length ? offset + 40 : null,
    how_to_use: "To add products to a Supplier source use preview_supplier_coverage (definition_id + template_ids), show the person the preview, and only after their yes apply_supplier_coverage. A product covered by another source is not moved here: that is chosen in Supplier coverage.",
  };
}

/** What adding these products to this source would do, checked against the live coverage (same rules as the database function). */
export async function planCoverage(client: SupabaseClient, args: { definition_id: string; template_ids: string[] }) {
  const definition = (await supplierRows<Definition>(client, "supplier_source_definitions", "id,brand_id,name,is_active", { id: args.definition_id })).at(0);
  if (!definition) throw new Error("Supplier source not found.");
  const problems: string[] = [];
  if (!definition.is_active) problems.push("This Supplier source is archived.");
  const { active, templates, families } = await brandState(client, definition.brand_id);
  const current = families.filter((family) => family.definition_id === definition.id).map((family) => family.template_id).sort();
  const ids = [...new Set(args.template_ids)];
  if (!ids.length || ids.length > MAX_COVERAGE_ADD) problems.push(`Add 1 to ${MAX_COVERAGE_ADD} products.`);
  const byId = new Map(templates.map((item) => [item.id, item]));
  const sourceName = new Map(active.map((item) => [item.id, item.name]));
  const adding: Array<{ template_id: string; product: string }> = [];
  for (const id of ids) {
    const template = byId.get(id);
    if (!template) { problems.push(`${id}: not an active product of this brand.`); continue; }
    const name = template.template_name ?? id;
    if (current.includes(id)) { problems.push(`${name}: already covered by ${definition.name}.`); continue; }
    const other = families.find((family) => family.template_id === id && family.definition_id !== definition.id);
    if (other) { problems.push(`${name}: already covered by ${sourceName.get(other.definition_id) ?? "another Supplier source"}. Choose which source keeps it in Supplier coverage.`); continue; }
    adding.push({ template_id: id, product: name });
  }
  const token = createHash("sha256").update(JSON.stringify([definition.id, current, adding.map((item) => item.template_id).sort()])).digest("hex").slice(0, 16);
  return { definition, current, adding, problems, token };
}

export async function previewSupplierCoverage(client: SupabaseClient, args: { definition_id: string; template_ids: string[] }) {
  const plan = await planCoverage(client, args);
  const ok = !plan.problems.length && plan.adding.length > 0;
  return {
    supplier_source: plan.definition.name,
    covered_now: plan.current.length,
    products_to_add: plan.adding,
    covered_after: plan.current.length + plan.adding.length,
    problems: plan.problems,
    preview_token: ok ? plan.token : null,
    note: "Covered products are compared with this source's imported price lists (Supplier price lines). Prices, links and quotations do not change. Undo takes exactly these products out again.",
    next_step: ok
      ? "Show the person the source and every product to add, and ask for a clear yes in the chat. Only then call apply_supplier_coverage with the same arguments, this preview_token and confirmed true."
      : "Fix the problems (or leave those products out) and preview again. Nothing was saved.",
  };
}

export async function applySupplierCoverage(client: SupabaseClient, args: { definition_id: string; template_ids: string[]; preview_token: string; confirmed: boolean }) {
  if (args.confirmed !== true) throw new Error("Show the person preview_supplier_coverage first and call again with confirmed true only after their clear yes in the chat.");
  const plan = await planCoverage(client, args);
  if (plan.problems.length || !plan.adding.length) throw new Error("These products can't be added now. Preview again. Nothing was saved.");
  if (plan.token !== args.preview_token) throw new Error("This Supplier source's coverage changed after the preview. Preview again and show the person. Nothing was saved.");
  const { data, error } = await client.rpc("mcp_add_supplier_coverage", { p_definition_id: plan.definition.id, p_template_ids: plan.adding.map((item) => item.template_id), p_expect_template_ids: plan.current });
  if (error || !data) throw new Error(error?.message ? `Not saved. ${error.message}` : "Could not add the products. Nothing was saved.");
  const saved = data as { change_id: string; added: number; covered_now: number };
  return {
    supplier_source: plan.definition.name,
    added: saved.added,
    covered_now: saved.covered_now,
    change_id: saved.change_id,
    next_step: "Tell the person which products were added and that undo_claude_change with this change_id takes them out again. get_template_price_lines now shows these products' price lines.",
  };
}
