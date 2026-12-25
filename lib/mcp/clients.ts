import type { SupabaseClient } from "@supabase/supabase-js";
import { searchTerm, unwrap } from "./format";

/** find_clients: look a client up by name before picks are saved for a new quotation, so no client is made twice. Read only. */
export async function findClients(client: SupabaseClient, args: { search: string; limit?: number }) {
  const term = searchTerm(args.search);
  if (term.length < 2) throw new Error("Give at least 2 letters of the client's name.");
  const rows = (unwrap(await client.from("clients").select("id,company_name,client_number,contact_person,city,is_active")
    .ilike("company_name", `%${term}%`).order("company_name").limit(Math.min(Math.max(args.limit ?? 10, 1), 25)), "clients") ?? []) as Array<{ id: string; company_name: string | null; client_number: string | null; contact_person: string | null; city: string | null; is_active: boolean | null }>;
  return {
    clients: rows.map((row) => ({ client_id: row.id, name: row.company_name, client_number: row.client_number, contact: row.contact_person, city: row.city, ...(row.is_active === false ? { inactive: true } : {}) })),
    note: rows.length
      ? "If one of these is the person's client, pass its client_id in new_quote. Only make a new client when none of them is the same company."
      : "No client with that name. A new client can be made from the picks page with new_quote.client_name.",
  };
}

/** Exact (case-insensitive) and close matches for a new client name. */
export async function clientNameMatches(client: SupabaseClient, name: string) {
  const term = searchTerm(name);
  if (!term) return { exact: null, close: [] as Array<{ client_id: string; name: string | null }> };
  const rows = (unwrap(await client.from("clients").select("id,company_name").ilike("company_name", `%${term.split(" ").filter((word) => word.length > 2).slice(0, 2).join("%") || term}%`).limit(10), "clients") ?? []) as Array<{ id: string; company_name: string | null }>;
  const exact = rows.find((row) => (row.company_name ?? "").trim().toLowerCase() === name.trim().toLowerCase()) ?? null;
  return { exact: exact ? { client_id: exact.id, name: exact.company_name } : null, close: rows.filter((row) => row !== exact).map((row) => ({ client_id: row.id, name: row.company_name })) };
}
