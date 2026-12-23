// Wafeq UAE e-invoicing, SANDBOX only. Server code only: it reads secrets from the environment.
// Never import this from a client component, and never log keys, secrets or tokens.
import { createHash, randomBytes } from "node:crypto";

export const WAFEQ_API_BASE = "https://api.wafeq.com/ae/v1"; // same for sandbox and live; the key decides
const OAUTH_BASE = "https://einvoicing.wafeq.com/sandbox/oauth";
const SCOPES = "invoices:write invoices:read taxpayer:read";

type Env = Record<string, string | undefined>;

/** Why Wafeq must not be called, or null when the sandbox setup is complete. */
export function wafeqConfigProblem(env: Env = process.env) {
  if (env.WAFEQ_ENV !== "sandbox") return "WAFEQ_ENV must be set to sandbox.";
  if (!env.WAFEQ_API_KEY?.startsWith("pk_test_")) return "WAFEQ_API_KEY must be a sandbox key starting with pk_test_.";
  const missing = ["WAFEQ_CLIENT_ID", "WAFEQ_CLIENT_SECRET", "WAFEQ_REDIRECT_URI"].filter((name) => !env[name]);
  return missing.length ? `Missing in the server environment: ${missing.join(", ")}.` : null;
}

export function wafeqApiHeaders(connection: { taxpayer_id: string; grant_id: string }, env: Env = process.env) {
  const problem = wafeqConfigProblem(env);
  if (problem) throw new Error(problem);
  return {
    Authorization: `Api-Key ${env.WAFEQ_API_KEY}`,
    "x-ae-taxpayer-id": connection.taxpayer_id,
    "x-ae-grant-id": connection.grant_id,
    "Content-Type": "application/json",
  };
}

export function randomToken() {
  return randomBytes(32).toString("base64url");
}

export function buildAuthorizeUrl(input: { clientId: string; redirectUri: string; state: string; verifier: string }) {
  return `${OAUTH_BASE}/authorize?${new URLSearchParams({
    response_type: "code",
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    scope: SCOPES,
    state: input.state,
    code_challenge: createHash("sha256").update(input.verifier).digest("base64url"),
    code_challenge_method: "S256",
    grant_label: "NOA",
  })}`;
}

/** Picks the taxpayer details. Access and refresh tokens are deliberately dropped. */
export function wafeqTokenConnection(body: Record<string, unknown>) {
  const text = (key: string) => (typeof body[key] === "string" ? (body[key] as string) : null);
  const taxpayerId = text("taxpayer_id");
  const grantId = text("grant_id");
  if (!taxpayerId || !grantId) return null;
  return {
    taxpayer_id: taxpayerId,
    grant_id: grantId,
    tin: text("tin"),
    taxpayer_name: text("taxpayer_name"),
    scope: Array.isArray(body.scope) ? body.scope.join(" ") : text("scope"),
  };
}

export async function exchangeWafeqCode(code: string, verifier: string, env: Env = process.env) {
  const problem = wafeqConfigProblem(env);
  if (problem) throw new Error(problem);
  const response = await fetch(`${OAUTH_BASE}/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${env.WAFEQ_CLIENT_ID}:${env.WAFEQ_CLIENT_SECRET}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: env.WAFEQ_REDIRECT_URI!,
      code_verifier: verifier,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const reason = typeof body.error === "string" ? ` (${body.error})` : "";
    throw new Error(`Wafeq refused the connection: status ${response.status}${reason}.`);
  }
  const connection = wafeqTokenConnection(body);
  // Field names only, never values: the response also carries tokens.
  if (!connection) throw new Error(`Wafeq's answer had no taxpayer_id or grant_id. Fields received: ${Object.keys(body).join(", ") || "none"}.`);
  return connection;
}
