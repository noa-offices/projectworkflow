/**
 * Images Claude uploads for one of its product drafts. They sit in a private bucket under
 * <user id>/<draft id>/, one file per row, and only become product images when the person
 * opens the draft and saves the template. A newer upload for the same row wins (files are
 * never overwritten or deleted by the connector).
 */
export const MCP_DRAFT_IMAGE_BUCKET = "mcp-draft-images";
export const MCP_DRAFT_IMAGE_MAX_BYTES = 3 * 1024 * 1024;
export const MCP_DRAFT_IMAGE_TYPES = ["image/webp", "image/png", "image/jpeg"] as const;
export type McpDraftImageType = (typeof MCP_DRAFT_IMAGE_TYPES)[number];

const EXTENSIONS: Record<McpDraftImageType, string> = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg" };
const TYPE_BY_EXTENSION: Record<string, McpDraftImageType> = { webp: "image/webp", png: "image/png", jpg: "image/jpeg" };

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): string | null {
  try {
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
    return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
  } catch {
    return null;
  }
}

export function mcpDraftImageFolder(userId: string, draftId: string): string {
  return `${userId}/${draftId}`;
}

export function mcpDraftImageObjectName(rowId: string, type: McpDraftImageType, stamp = Date.now()): string {
  return `r_${toBase64Url(rowId)}.${stamp}.${EXTENSIONS[type]}`;
}

export function parseMcpDraftImageObjectName(name: string): { rowId: string; stamp: number; type: McpDraftImageType } | null {
  const match = /^r_([A-Za-z0-9_-]+)\.(\d{1,16})\.(webp|png|jpg)$/.exec(name);
  if (!match) return null;
  const rowId = fromBase64Url(match[1]);
  return rowId ? { rowId, stamp: Number(match[2]), type: TYPE_BY_EXTENSION[match[3]] } : null;
}

/** The newest file per row. */
export function latestMcpDraftImages(names: string[]): Array<{ rowId: string; name: string; stamp: number }> {
  const byRow = new Map<string, { rowId: string; name: string; stamp: number }>();
  for (const name of names) {
    const parsed = parseMcpDraftImageObjectName(name);
    if (!parsed) continue;
    const current = byRow.get(parsed.rowId);
    if (!current || parsed.stamp > current.stamp) byRow.set(parsed.rowId, { rowId: parsed.rowId, name, stamp: parsed.stamp });
  }
  return [...byRow.values()];
}

/** Reads the file's own first bytes, so a wrong content type can't slip through. */
export function detectMcpDraftImageType(bytes: Uint8Array): McpDraftImageType | null {
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

/** Row ids "@product-1" .. "@product-20" are the product's own reference images (main photo first), not a pricing row. */
export function isMcpDraftProductImage(rowId: string): boolean {
  return /^@product-([1-9]|1\d|20)$/.test(rowId);
}

export function mcpDraftProductImageOrder(rowId: string): number {
  return Number(rowId.slice("@product-".length)) || 99;
}

/**
 * Row ids "@page-1" .. "@page-2000" are whole price list pages Claude uploads so the server can crop
 * row photos from them (crop_draft_images). They are never product or row images, and the app
 * removes them once the draft is no longer pending.
 */
export function isMcpDraftPageImage(rowId: string): boolean {
  return /^@page-([1-9]\d{0,2}|1\d{3}|2000)$/.test(rowId);
}

/** File-name prefix of every page picture: base64url of "@page-" (6 bytes, so it never changes). */
export const MCP_DRAFT_PAGE_IMAGE_NAME_PREFIX = "r_QHBhZ2Ut";
