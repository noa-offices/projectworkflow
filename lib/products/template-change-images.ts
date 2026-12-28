import type { ProductTemplateDraft } from "./product-template-draft";
import { reviewPasteRows } from "./review-paste-rows";
import { savedPictureForReviewRow } from "./smart-product-row-images";

export type ClaudeRowImage = { rowId: string; url: string };
export type ClaudeRowImageTarget = { rowId: string; url: string; sourceKey: string; label: string; savedUrl: string | null };

/**
 * Where each photo Claude cropped for a saved product goes in Edit in Smart Setup: the one row or
 * accessory item with that id, its label, and the picture already saved there (if any). Photos
 * whose id matches no row, or more than one row, are returned as not placed.
 */
export function claudeRowImageTargets(draft: ProductTemplateDraft, images: readonly ClaudeRowImage[], savedPictures: Readonly<Record<string, { previewUrl: string | null }>>): { targets: ClaudeRowImageTarget[]; notPlaced: string[] } {
  const rows = reviewPasteRows(draft);
  const targets: ClaudeRowImageTarget[] = [];
  const notPlaced: string[] = [];
  for (const image of images) {
    const matches = rows.filter((row) => row.rowId === image.rowId);
    if (matches.length !== 1) { notPlaced.push(image.rowId); continue; }
    const row = matches[0];
    const code = row.supplierCodes[0];
    targets.push({ rowId: image.rowId, url: image.url, sourceKey: row.sourceKey, label: [code, row.displayName ?? row.label ?? row.rowId].filter(Boolean).join(" - "), savedUrl: savedPictureForReviewRow(savedPictures, row.sourceKey, row.rowId)?.previewUrl ?? null });
  }
  return { targets, notPlaced };
}

/** A photo replaces a saved picture only when the person ticks it; rows without one are ticked by default. */
export function claudeRowImageTicked(target: ClaudeRowImageTarget, choices: Readonly<Record<string, boolean>>): boolean {
  return choices[target.rowId] ?? !target.savedUrl;
}
