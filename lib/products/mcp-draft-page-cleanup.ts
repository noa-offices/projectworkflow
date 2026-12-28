import type { SupabaseClient } from "@supabase/supabase-js";
import { MCP_DRAFT_IMAGE_BUCKET, MCP_DRAFT_PAGE_IMAGE_NAME_PREFIX, mcpDraftImageFolder } from "./mcp-draft-images";

/** Names of the price list page pictures (@page-N) among a draft folder's files. */
export function mcpDraftPagePictureNames(names: readonly string[]): string[] {
  return names.filter((name) => name.startsWith(MCP_DRAFT_PAGE_IMAGE_NAME_PREFIX));
}

/**
 * Removes the price list page pictures (@page-N) Claude uploaded as crop sources, once their draft is
 * added (or was discarded). Row and product photos are left alone. Runs with the person's own session:
 * the database lets it delete only page pictures in their own folder of a draft that is no longer
 * pending, and never with a connector token. Failures are logged and never block the save.
 */
export async function removeMcpDraftPagePictures(supabase: SupabaseClient, userId: string, draftId: string): Promise<number> {
  let removed = 0;
  try {
    // This draft, plus page pictures left by the person's recently discarded drafts (discarding goes through the connector, which can't delete).
    const { data: discarded } = await supabase.from("mcp_drafts").select("id").eq("created_by", userId).in("kind", ["product_template", "template_update"]).eq("status", "discarded").order("updated_at", { ascending: false }).limit(10);
    const draftIds = [...new Set([draftId, ...((discarded ?? []) as Array<{ id: string }>).map((row) => row.id)])];
    for (const id of draftIds) {
      const folder = mcpDraftImageFolder(userId, id);
      const { data: files, error } = await supabase.storage.from(MCP_DRAFT_IMAGE_BUCKET).list(folder, { limit: 1000 });
      if (error || !files?.length) continue;
      const pages = mcpDraftPagePictureNames(files.map((file) => file.name));
      if (!pages.length) continue;
      const { data: gone, error: removeError } = await supabase.storage.from(MCP_DRAFT_IMAGE_BUCKET).remove(pages.map((name) => `${folder}/${name}`));
      if (removeError) { console.error("[mcp] could not remove draft page pictures", { draftId: id, message: removeError.message }); continue; }
      removed += gone?.length ?? 0;
    }
  } catch (error) {
    console.error("[mcp] draft page picture cleanup failed", error);
  }
  return removed;
}
