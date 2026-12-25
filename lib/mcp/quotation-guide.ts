import type { SupabaseClient } from "@supabase/supabase-js";
import { quotationGuideSections } from "../quotations/quotation-guide";

/** The newest quotation guide, whole or one section. Read-only. */
export async function getQuotationGuide(client: SupabaseClient, args: { section?: number }) {
  const { data, error } = await client.from("quotation_guides").select("version,body,created_at").order("version", { ascending: false }).limit(1).maybeSingle<{ version: number; body: string; created_at: string }>();
  if (error) throw new Error("Could not read the quotation guide.");
  if (!data) return { available: false, note: "No quotation guide has been uploaded yet (Settings > Quotation Guide for Claude). Follow the normal quotation rules." };
  const sections = quotationGuideSections(data.body);
  if (args.section !== undefined) {
    const section = sections.find((item) => item.number === args.section);
    if (!section) return { available: true, version: data.version, error: `No section ${args.section}.`, sections: sections.filter((item) => item.number !== null).map((item) => item.title) };
    return { available: true, version: data.version, section: section.title, text: section.text };
  }
  return {
    available: true,
    version: data.version,
    updated: data.created_at.slice(0, 10),
    how_to_use: "Follow this guide for structure, grouping, item wording, room sets, options and terms. Take every price, code, size, image, origin, warranty and lead time from ProjectWorkflow, never from the guide or from memory. Leave a missing price blank and say so.",
    sections: sections.filter((item) => item.number !== null).map((item) => item.title),
    guide: data.body,
  };
}
