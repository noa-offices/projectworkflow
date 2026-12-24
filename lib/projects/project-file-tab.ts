// The Project File's active tab, kept in the URL (?tab=payments) so a sub-page can return to it.

export const PROJECT_TABS = ["overview", "vendors", "payments", "schedule", "activity", "documents", "items"] as const;
export type ProjectTab = (typeof PROJECT_TABS)[number];

/** Anything but one exact tab name is Overview. */
export function parseProjectTab(value: unknown): ProjectTab {
  return PROJECT_TABS.find((tab) => tab === value) ?? "overview";
}

/** The query string for a tab, keeping the other parameters. */
export function projectTabQuery(search: string, tab: ProjectTab) {
  const params = new URLSearchParams(search);
  params.set("tab", tab);
  return `?${params.toString()}`;
}

export function projectFileHref(orderNo: string, tab: ProjectTab) {
  return `/projects/orders/${encodeURIComponent(orderNo)}${projectTabQuery("", tab)}`;
}

/** A tab the page passes no content for cannot be shown. */
export function availableProjectTab(tab: ProjectTab, content: unknown): ProjectTab {
  return content === null || content === undefined || content === false || content === "" ? "overview" : tab;
}

export type ProjectTabState = { url: string | null; tab: ProjectTab };

/**
 * Follows the URL only when its tab value changes. A server redirect that drops the value (?message=...)
 * keeps the tab that is open.
 */
export function followProjectTabUrl(state: ProjectTabState, url: string | null): ProjectTabState {
  if (url === state.url) return state;
  return { url, tab: url === null ? state.tab : parseProjectTab(url) };
}
