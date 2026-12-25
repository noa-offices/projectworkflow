/** Keep auth return destinations on this site, including after URL decoding. */
export function safeAuthRedirectPath(value: string | null | undefined): string {
  if (!value?.startsWith("/")) return "/";

  let decoded = value;
  try {
    while (decoded.includes("%")) {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    }
  } catch {
    return "/";
  }

  if (
    !decoded.startsWith("/")
    || decoded.startsWith("//")
    || decoded.includes("\\")
    || /[a-z][a-z\d+.-]*:/i.test(decoded)
    || Array.from(decoded).some((character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127)
  ) return "/";

  return value;
}

/** Where a successful sign-in goes: the safe return path if one was given, otherwise the dashboard as before. */
export function signedInDestination(next: string | null | undefined): string {
  const path = safeAuthRedirectPath(next);
  return path === "/" ? "/dashboard" : path;
}

/** The sign-in page with a message, keeping the return path across a failed attempt. */
export function loginPath(message: string, next: string | null | undefined): string {
  const path = safeAuthRedirectPath(next);
  return `/login?message=${encodeURIComponent(message)}${path === "/" ? "" : `&next=${encodeURIComponent(path)}`}`;
}
