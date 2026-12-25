import assert from "node:assert/strict";
import test, { mock } from "node:test";

mock.module("server-only", { defaultExport: {} });
mock.module("next/navigation", { namedExports: { redirect: (path: string) => { throw new Error(`redirect:${path}`); } } });

const { connectorClientId, getBrowserUser, isConnectorSession } = await import("./auth-connector");

type Row = Record<string, unknown>;
const jwt = (claims: Row) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
const BROWSER = jwt({ sub: "u1", role: "authenticated" });
const CONNECTOR = jwt({ sub: "u1", role: "authenticated", client_id: "claude-connector" });

function fakeSupabase(accessToken: string | null, user: Row | null = { id: "u1" }) {
  return {
    auth: {
      getUser: async () => ({ data: { user }, error: user ? null : { message: "bad jwt" } }),
      getSession: async () => ({ data: { session: accessToken ? { access_token: accessToken } : null }, error: null }),
    },
  } as never;
}

test("only a client_id claim marks a connector token", () => {
  assert.equal(connectorClientId(CONNECTOR), "claude-connector");
  for (const token of [BROWSER, jwt({ client_id: "" }), jwt({ client_id: 5 }), "garbage", "", null, undefined]) {
    assert.equal(connectorClientId(token), null, String(token));
  }
});

test("a normal browser sign-in is unchanged", async () => {
  assert.deepEqual(await getBrowserUser(fakeSupabase(BROWSER)), { id: "u1" });
  assert.equal(await isConnectorSession(fakeSupabase(BROWSER)), false);
});

test("a cookie session holding a connector token is signed out", async () => {
  assert.equal(await getBrowserUser(fakeSupabase(CONNECTOR)), null);
  assert.equal(await isConnectorSession(fakeSupabase(CONNECTOR)), true);
});

test("no user stays signed out", async () => {
  assert.equal(await getBrowserUser(fakeSupabase(BROWSER, null)), null);
  assert.equal(await getBrowserUser(fakeSupabase(null, null)), null);
});

test("getRequestUser and requireActiveUser treat a connector cookie session as signed out", async () => {
  let token = CONNECTOR;
  mock.module("./supabase/server", { namedExports: { createClient: async () => fakeSupabase(token) } });
  const { getRequestUser, requireActiveUser } = await import("./auth");

  assert.equal(await getRequestUser(), null);
  await assert.rejects(requireActiveUser(), /redirect:\/login/);

  token = BROWSER;
  assert.deepEqual(await getRequestUser(), { id: "u1" });
});
