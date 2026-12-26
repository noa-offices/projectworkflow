import { addPickSectionAction, finishQuotePicksAction, type PickSectionResult } from "@/app/quotations/claude-picks/actions";
import { quotationWorkspaceDb } from "@/lib/local/quotation-db";
export { quotePicksSummary } from "@/lib/products/quote-picks-draft";

export type QuotePicksRun = { added: number; problems: PickSectionResult["failed"]; finished: boolean };

/** True when this browser holds builder changes for the quotation that were not saved to the software yet. */
export async function hasUnsavedLocalQuotation(quotationId: string): Promise<boolean> {
  try {
    const row = await quotationWorkspaceDb().quotationWorkspaceIndex.get(quotationId);
    return Boolean(row?.has_unsaved_changes);
  } catch {
    return false;
  }
}

/** Adds Claude's picks section by section with the app's own actions; marks the picks used only when something was added. */
export async function runQuotePicks(draftId: string, quotationId: string, sections: Array<{ title: string; kind: string }>, onProgress: (text: string) => void): Promise<QuotePicksRun> {
  const problems: PickSectionResult["failed"] = [];
  let added = 0;
  let parent: string | null = null;
  for (let index = 0; index < sections.length; index += 1) {
    onProgress(`Adding section ${index + 1} of ${sections.length}: ${sections[index].title}...`);
    // kind is the section's placement: "main" (a header), "sub" (under the last main) or "standalone" (a section of its own).
    const result = await addPickSectionAction(draftId, quotationId, index, sections[index].kind === "sub" ? parent : null);
    if (sections[index].kind === "main") parent = result.sectionId;
    else if (sections[index].kind === "standalone") parent = null;
    added += result.added;
    problems.push(...result.failed);
  }
  if (!added) return { added, problems, finished: false };
  await finishQuotePicksAction(draftId, quotationId);
  return { added, problems, finished: true };
}

