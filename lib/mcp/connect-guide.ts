/**
 * Who sees the "Connect AI assistant" page. Owner and admin managers only for now; to open it to all
 * active staff later, widen this one list (the page, the settings card and the sidebar link all read it).
 */
const CONNECT_GUIDE_ROLES: ReadonlySet<string> = new Set(["system_owner", "admin_manager"]);

export function canSeeConnectGuide(role: string | null | undefined): boolean {
  return CONNECT_GUIDE_ROLES.has(role ?? "");
}

export const CONNECT_GUIDE_PATH = "/settings/ai-connector";
