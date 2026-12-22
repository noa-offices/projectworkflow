const focusCheckIntervalMs = 60_000;

export function canCheckWorkspaceOnFocus(now: number, lastCheck: number | null) {
  return lastCheck === null || now - lastCheck >= focusCheckIntervalMs;
}

export function shouldRefreshWorkspaceForVersion(baseVersion: string | undefined, serverVersion: string | null | undefined) {
  return Boolean(serverVersion && serverVersion !== baseVersion);
}
