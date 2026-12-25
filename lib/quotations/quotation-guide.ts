/** The quotation guide Claude reads through the connector. Pure helpers shared by the upload and the connector tool. */
export const QUOTATION_GUIDE_MAX_CHARS = 200_000;
export const QUOTATION_GUIDE_MIN_CHARS = 200;

export type QuotationGuideCheck = { ok: true; body: string } | { ok: false; message: string };

/** Normalises an uploaded Markdown file: line endings, trailing spaces, size limits. */
export function checkQuotationGuideText(raw: unknown): QuotationGuideCheck {
  if (typeof raw !== "string") return { ok: false, message: "Choose the guide file (.md or .txt)." };
  const body = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n").map((line) => line.replace(/\s+$/, "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (body.length < QUOTATION_GUIDE_MIN_CHARS) return { ok: false, message: "The guide is too short." };
  if (body.length > QUOTATION_GUIDE_MAX_CHARS) return { ok: false, message: "The guide is too long (200,000 characters at most)." };
  return { ok: true, body };
}

export type QuotationGuideSection = { number: number | null; title: string; text: string };

/** Splits the guide at its "## " headings. The text before the first heading is the intro (number null). */
export function quotationGuideSections(body: string): QuotationGuideSection[] {
  const parts = body.split(/\n(?=## )/);
  return parts.map((part, index) => {
    const heading = index === 0 && !part.startsWith("## ") ? null : part.split("\n", 1)[0].replace(/^##\s+/, "").trim();
    const number = heading ? Number.parseInt(heading, 10) : NaN;
    return { number: Number.isFinite(number) ? number : null, title: heading ?? "Introduction", text: part.trim() };
  });
}
