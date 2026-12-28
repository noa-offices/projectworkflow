import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { unwrap } from "./format";

/**
 * Claude and Linked Product Families (pedestals, screens, desk accessories linked to a desk or workstation).
 * Same table and the same options as the link form in Product Setup. Claude shows a preview, and only after the person's
 * yes in the chat saves the whole batch through mcp_apply_template_links: logged, undoable, never deleted
 * (remove switches a link off). Prices, other product data and saved quotations are not touched.
 */
export const MAX_LINK_CHANGES = 60;
export const MAX_LINK_PRODUCTS = 30;

type Template = { id: string; template_name: string; brand_id: string | null; is_active: boolean; lifecycle_status: string | null };
type LinkRow = {
  id: string; parent_template_id: string; linked_template_id: string; label: string | null; is_required: boolean; allow_multiple: boolean;
  add_to_parent_price: boolean; append_to_specification: boolean; default_qty: number | string; sort_order: number; is_active: boolean; updated_at: string;
};
const LINK_COLUMNS = "id,parent_template_id,linked_template_id,label,is_required,allow_multiple,add_to_parent_price,append_to_specification,default_qty,sort_order,is_active,updated_at";

export type LinkOptions = { label?: string | null; required?: boolean; several_allowed?: boolean; price_added_to_line?: boolean; spec_appended?: boolean; default_qty?: number; sort_order?: number };
export type LinkChangeRequest = LinkOptions & { action: "add" | "change" | "remove"; template_id: string; linked_template_id: string };

/** What the RPC gets for one link: the app form's columns, plus the link's updated_at seen at preview time. */
export type PlannedLink = {
  op: "add" | "change" | "remove"; parent_template_id: string; linked_template_id: string; expect_updated_at: string | null;
  label?: string | null; is_required?: boolean; allow_multiple?: boolean; add_to_parent_price?: boolean; append_to_specification?: boolean; default_qty?: number; sort_order?: number;
};

/** The app form's defaults for a new link (Product Setup: optional, several allowed, price and specification added, qty 0). */
export const NEW_LINK_DEFAULTS = { label: null, is_required: false, allow_multiple: true, add_to_parent_price: true, append_to_specification: true, default_qty: 0, sort_order: 0 } as const;

function view(row: Pick<LinkRow, "label" | "is_required" | "allow_multiple" | "add_to_parent_price" | "append_to_specification" | "default_qty" | "sort_order"> & { is_active?: boolean }) {
  return {
    label: row.label ?? null,
    required: row.is_required,
    several_allowed: row.allow_multiple,
    price_added_to_line: row.add_to_parent_price,
    spec_appended: row.append_to_specification,
    default_qty: Number(row.default_qty),
    sort_order: row.sort_order,
    ...(row.is_active === undefined ? {} : { on: row.is_active }),
  };
}

/** The option columns a change asks for, in the table's names. Only given options for a change; app defaults fill a new link. */
export function optionColumns(change: LinkOptions, base: typeof NEW_LINK_DEFAULTS | null) {
  const given: Partial<PlannedLink> = {};
  if (change.label !== undefined) given.label = change.label === null ? null : change.label.trim() || null;
  if (change.required !== undefined) given.is_required = change.required;
  if (change.several_allowed !== undefined) given.allow_multiple = change.several_allowed;
  if (change.price_added_to_line !== undefined) given.add_to_parent_price = change.price_added_to_line;
  if (change.spec_appended !== undefined) given.append_to_specification = change.spec_appended;
  if (change.default_qty !== undefined) given.default_qty = change.default_qty;
  if (change.sort_order !== undefined) given.sort_order = change.sort_order;
  return base ? { ...base, ...given } : given;
}

export function linksToken(planned: PlannedLink[]): string {
  const sorted = [...planned].sort((a, b) => `${a.parent_template_id}${a.linked_template_id}`.localeCompare(`${b.parent_template_id}${b.linked_template_id}`));
  return createHash("sha256").update(JSON.stringify(sorted)).digest("hex").slice(0, 16);
}

async function loadTemplates(client: SupabaseClient, ids: string[]) {
  const rows = (unwrap(await client.from("product_templates").select("id,template_name,brand_id,is_active,lifecycle_status").in("id", [...new Set(ids)]), "products") ?? []) as Template[];
  const brandIds = [...new Set(rows.map((row) => row.brand_id).filter((value): value is string => Boolean(value)))];
  const brands = brandIds.length ? ((unwrap(await client.from("brands").select("id,name").in("id", brandIds), "brands") ?? []) as Array<{ id: string; name: string }>) : [];
  const brandName = new Map(brands.map((brand) => [brand.id, brand.name]));
  return { byId: new Map(rows.map((row) => [row.id, row])), brandName };
}

/** get_template_links: the products linked to each product (on and switched off). */
export async function getTemplateLinks(client: SupabaseClient, args: { template_ids: string[] }) {
  const ids = [...new Set(args.template_ids)];
  if (!ids.length || ids.length > MAX_LINK_PRODUCTS) throw new Error(`Give 1 to ${MAX_LINK_PRODUCTS} products.`);
  const links = (unwrap(await client.from("product_template_linked_families").select(LINK_COLUMNS).in("parent_template_id", ids).order("sort_order"), "linked products") ?? []) as LinkRow[];
  const { byId, brandName } = await loadTemplates(client, [...ids, ...links.map((link) => link.linked_template_id)]);
  return {
    products: ids.map((templateId) => {
      const template = byId.get(templateId);
      if (!template) return { template_id: templateId, error: "No product with this id is visible to you.", links: [], switched_off_links: [] };
      const own = links.filter((link) => link.parent_template_id === templateId);
      const describe = (link: LinkRow) => {
        const child = byId.get(link.linked_template_id);
        return {
          link_id: link.id,
          linked_product: child?.template_name ?? link.linked_template_id,
          linked_template_id: link.linked_template_id,
          ...(child && child.brand_id !== template.brand_id ? { other_brand: brandName.get(child.brand_id ?? "") ?? "other brand" } : {}),
          ...(child && !child.is_active ? { linked_product_inactive: true } : {}),
          ...view(link),
        };
      };
      return {
        template_id: template.id,
        product: template.template_name,
        brand: brandName.get(template.brand_id ?? "") ?? null,
        ...(template.is_active ? {} : { inactive: true }),
        links: own.filter((link) => link.is_active).map(describe),
        switched_off_links: own.filter((link) => !link.is_active).map(describe),
      };
    }),
  };
}

/** Checks every change against the live links and products; returns the RPC payload, before/after rows and any problems. */
export async function planLinkChanges(client: SupabaseClient, changes: LinkChangeRequest[]) {
  if (!changes.length || changes.length > MAX_LINK_CHANGES) throw new Error(`Give 1 to ${MAX_LINK_CHANGES} link changes.`);
  const keys = new Set<string>();
  for (const change of changes) {
    const key = `${change.template_id}|${change.linked_template_id}`;
    if (keys.has(key)) throw new Error("The same link is in the list twice. Give each product pair once.");
    keys.add(key);
  }
  const parentIds = [...new Set(changes.map((change) => change.template_id))];
  const existing = (unwrap(await client.from("product_template_linked_families").select(LINK_COLUMNS).in("parent_template_id", parentIds), "linked products") ?? []) as LinkRow[];
  const { byId, brandName } = await loadTemplates(client, changes.flatMap((change) => [change.template_id, change.linked_template_id]));
  const planned: PlannedLink[] = [];
  const rows: Array<Record<string, unknown>> = [];
  const problems: Array<{ product: string; linked_product: string; problem: string }> = [];
  const warnings: string[] = [];

  for (const change of changes) {
    const parent = byId.get(change.template_id);
    const child = byId.get(change.linked_template_id);
    const names = { product: parent?.template_name ?? change.template_id, linked_product: child?.template_name ?? change.linked_template_id };
    const fail = (problem: string) => problems.push({ ...names, problem });
    if (!parent) { fail("No product with this id is visible to you."); continue; }
    if (!child) { fail("No linked product with this id is visible to you."); continue; }
    if (parent.id === child.id) { fail("A product can't be linked to itself."); continue; }
    const current = existing.find((link) => link.parent_template_id === parent.id && link.linked_template_id === child.id) ?? null;
    if (change.action !== "remove" && (!parent.is_active || !child.is_active)) { fail("Both products must be active."); continue; }
    let next: Record<string, unknown> | null = null;
    let entry: PlannedLink;
    if (change.action === "add") {
      if (current?.is_active) { fail("Already linked. Use change to change its options."); continue; }
      const columns = optionColumns(change, NEW_LINK_DEFAULTS) as typeof NEW_LINK_DEFAULTS;
      entry = { op: "add", parent_template_id: parent.id, linked_template_id: child.id, expect_updated_at: current?.updated_at ?? null, ...columns };
      next = view({ ...columns, is_active: true });
    } else if (change.action === "change") {
      if (!current?.is_active) { fail("Not linked now, so there is nothing to change. Use add."); continue; }
      const columns = optionColumns(change, null);
      if (!Object.keys(columns).length) { fail("Give at least one option to change."); continue; }
      entry = { op: "change", parent_template_id: parent.id, linked_template_id: child.id, expect_updated_at: current.updated_at, ...columns };
      next = view({ ...current, ...columns } as LinkRow);
    } else {
      if (!current?.is_active) { fail("This link is already off."); continue; }
      entry = { op: "remove", parent_template_id: parent.id, linked_template_id: child.id, expect_updated_at: current.updated_at };
      next = { ...view(current), on: false };
    }
    if (parent.brand_id !== child.brand_id && change.action !== "remove") {
      warnings.push(`${child.template_name} is ${brandName.get(child.brand_id ?? "") ?? "another brand"}, not ${brandName.get(parent.brand_id ?? "") ?? "the same brand"} like ${parent.template_name}. Product Setup allows this; say it to the person.`);
    }
    planned.push(entry);
    rows.push({ ...names, action: change.action, ...(current && change.action === "add" ? { note: "Switches an old, switched-off link on again." } : {}), before: current ? view(current) : null, after: next });
  }
  return { planned, rows, problems, warnings };
}

/** preview_template_links: what the batch would do. Changes nothing. */
export async function previewTemplateLinks(client: SupabaseClient, args: { changes: LinkChangeRequest[] }) {
  const plan = await planLinkChanges(client, args.changes);
  const ready = !plan.problems.length && plan.planned.length > 0;
  return {
    links: plan.rows,
    ...(plan.problems.length ? { problems: plan.problems } : {}),
    ...(plan.warnings.length ? { warnings: plan.warnings } : {}),
    preview_token: ready ? linksToken(plan.planned) : null,
    unchanged: "Prices, other product data and saved quotations do not change. New quotation lines will offer the linked products.",
    next_step: ready
      ? "Show the person every link with before and after and any warnings, and ask for a clear yes in the chat. Only then call apply_template_links with the same changes, this preview_token and confirmed true."
      : "Fix or leave out the changes with problems and preview again. Nothing can be saved while there are problems.",
  };
}

/** apply_template_links: saves the previewed batch in one go. */
export async function applyTemplateLinks(client: SupabaseClient, args: { changes: LinkChangeRequest[]; preview_token: string; confirmed: boolean }) {
  if (args.confirmed !== true) throw new Error("Show preview_template_links to the person and call again with confirmed true only after their yes in the chat.");
  const plan = await planLinkChanges(client, args.changes);
  if (plan.problems.length) throw new Error("Some links have problems now. Preview again. Nothing was saved.");
  if (linksToken(plan.planned) !== args.preview_token) throw new Error("The links changed after the preview. Preview again and show the person the new list. Nothing was saved.");
  const { data, error } = await client.rpc("mcp_apply_template_links", { p_changes: plan.planned });
  if (error) throw new Error(error.message);
  const result = data as { change_id: string; links_changed: number };
  return {
    saved: true,
    links_changed: result.links_changed,
    change_id: result.change_id,
    links: plan.rows.map((row) => ({ product: row.product, linked_product: row.linked_product, action: row.action })),
    note: "Logged. undo_claude_change with this change_id puts every link of this batch back as it was (new links switched off, nothing deleted). Quotation lines already saved are not changed.",
  };
}
