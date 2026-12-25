export const MAX_ROWS = 25;
const MAX_TEXT = 500;

export function trim(value: string | null | undefined, max = MAX_TEXT): string | null {
  if (!value) return null;
  return value.length > max ? `${value.slice(0, max)}… (trimmed)` : value;
}

/** Keeps user text from changing the meaning of a PostgREST filter. */
export function searchTerm(value: string | undefined): string {
  return (value ?? "").replace(/[,()%*_\\"'.:]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

export function unwrap<T>(result: { data: T; error: { message?: string; code?: string } | null }, what: string): T {
  if (result.error) {
    console.error("[mcp] read failed", { what, code: result.error.code });
    throw new Error(`Could not read ${what}.`);
  }
  return result.data;
}
