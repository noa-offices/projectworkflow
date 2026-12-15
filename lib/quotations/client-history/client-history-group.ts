import { specPreview, type ClientHistoryListItem } from "./client-history";

export type ClientHistoryGroup = {
  key: string;
  entries: [ClientHistoryListItem, ...ClientHistoryListItem[]];
};

/** Group only the entries returned by the current search and kind filter. */
export function groupClientHistory(items: readonly ClientHistoryListItem[]): ClientHistoryGroup[] {
  const newestFirst = [...items].sort((a, b) => Date.parse(b.lastQuotedAt) - Date.parse(a.lastQuotedAt));
  const groups = new Map<string, ClientHistoryGroup>();
  for (const item of newestFirst) {
    const key = item.kind !== "custom" && item.templateId
      ? JSON.stringify([item.templateId, item.brand, item.itemName])
      : `entry:${item.id}`;
    const group = groups.get(key);
    if (group) group.entries.push(item);
    else groups.set(key, { key, entries: [item] });
  }
  return [...groups.values()];
}

function sharedLeadingWords(words: string[], sibling: string[]): number {
  let count = 0;
  while (count < words.length && count < sibling.length && words[count] === sibling[count]) count++;
  return count;
}

/** Start the preview where the closest distinct sibling's specification diverges. */
export function configurationSpecPreviews(specifications: readonly string[]): string[] {
  const texts = specifications.map((specification) => specification.replace(/\s+/g, " ").trim());
  const distinctSpecs = [...new Set(texts)].filter(Boolean).sort()
    .map((text) => ({ text, words: text.split(" ") }));
  // In sorted order, a closest match for any shared prefix is an immediate neighbor.
  const previews = new Map(distinctSpecs.map(({ text, words }, index) => {
    const prefix = Math.max(
      sharedLeadingWords(words, distinctSpecs[index - 1]?.words ?? []),
      sharedLeadingWords(words, distinctSpecs[index + 1]?.words ?? []),
    );
    return [text, specPreview(words.slice(prefix).join(" ") || text)];
  }));
  return texts.map((text) => previews.get(text) ?? "");
}
