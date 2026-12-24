/**
 * The saved list of client-facing brand names (public.client_brand_names). Server only.
 * A convenience list for the builder dialog: quotation rows store the text, never an id from here.
 */

import type { AppRole } from "@/lib/supabase/types";
import { createClient } from "@/lib/supabase/server";
import type { SavedBrand } from "./client-brand-bulk";

export type ClientBrandNameRow = { id: string; name: string; default_country: string | null; is_active: boolean };

export const canManageClientBrandNames = (role: AppRole | null | undefined) =>
  role === "system_owner" || role === "admin_manager" || role === "procurement_manager";

export const canUseClientBrandNames = (role: AppRole | null | undefined) =>
  canManageClientBrandNames(role) || role === "sales_designer" || role === "sales_coordinator" || role === "designer";

/** True while the migration has not been applied yet. */
export const isMissingListError = (error: { code?: string } | null | undefined) =>
  error?.code === "PGRST205" || error?.code === "42P01";

/** Every name, switched-off ones included, ordered by name. */
export async function readClientBrandNames() {
  const supabase = await createClient();
  return supabase.from("client_brand_names").select("id,name,default_country,is_active").order("name", { ascending: true }).returns<ClientBrandNameRow[]>();
}

/** The names the dialog offers. Empty on any problem: the dialog works without the list. */
export async function loadActiveClientBrandNames(): Promise<SavedBrand[]> {
  try {
    const { data, error } = await readClientBrandNames();
    if (error) return [];
    return (data ?? []).filter((row) => row.is_active).map((row) => ({ name: row.name, country: row.default_country }));
  } catch {
    return [];
  }
}
