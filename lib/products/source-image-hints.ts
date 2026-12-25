/**
 * Where a row's product photo sits in the supplier PDF, as Claude read it: a page number and a box given as
 * fractions (0 to 1) of the page width and height, measured from the top-left corner. Only a suggestion:
 * Smart Setup crops it from the person's own PDF and they can redo any image with the normal crop tool.
 */
export type SourceImageHint = { rowId: string; page: number; box: { x: number; y: number; width: number; height: number } };

const MAX_HINTS = 300;
const fraction = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;

/** Keeps only well-formed hints; anything else is dropped rather than guessed. */
export function parseSourceImageHints(value: unknown): SourceImageHint[] {
  if (!Array.isArray(value)) return [];
  const hints: SourceImageHint[] = [];
  for (const raw of value.slice(0, MAX_HINTS)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const box = item.box as Record<string, unknown> | undefined;
    const rowId = typeof item.rowId === "string" ? item.rowId.trim() : "";
    if (!rowId || rowId.length > 200 || !Number.isInteger(item.page) || (item.page as number) < 1 || !box) continue;
    if (![box.x, box.y, box.width, box.height].every(fraction)) continue;
    const x = box.x as number, y = box.y as number, width = box.width as number, height = box.height as number;
    if (width < 0.01 || height < 0.01 || x + width > 1.0001 || y + height > 1.0001) continue;
    hints.push({ rowId, page: item.page as number, box: { x, y, width, height } });
  }
  return hints;
}

/** Pixel rectangle on a rendered page of the given size. */
export function sourceImageHintRect(hint: SourceImageHint, pageWidth: number, pageHeight: number) {
  return {
    x: Math.round(hint.box.x * pageWidth),
    y: Math.round(hint.box.y * pageHeight),
    width: Math.max(1, Math.round(hint.box.width * pageWidth)),
    height: Math.max(1, Math.round(hint.box.height * pageHeight)),
  };
}
