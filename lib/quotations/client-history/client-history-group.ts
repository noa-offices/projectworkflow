import { specPreview, type ClientHistoryListItem } from "./client-history";
import { configurationTextDifferences } from "../product-picker-groups";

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

/** Start the preview where the closest distinct sibling's specification diverges. */
export function configurationSpecPreviews(specifications: readonly string[]): string[] {
  return configurationTextDifferences(specifications).map(({ text, difference }) => specPreview(difference || text));
}
