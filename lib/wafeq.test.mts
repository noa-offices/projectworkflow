import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { buildAuthorizeUrl, wafeqConfigProblem, wafeqTokenConnection } from "./wafeq";

const env = {
  WAFEQ_ENV: "sandbox",
  WAFEQ_API_KEY: "pk_test_abc",
  WAFEQ_CLIENT_ID: "id",
  WAFEQ_CLIENT_SECRET: "secret",
  WAFEQ_REDIRECT_URI: "http://localhost:3000/api/wafeq/callback",
};

test("only a sandbox setup with a pk_test_ key is accepted", () => {
  assert.equal(wafeqConfigProblem(env), null);
  assert.match(wafeqConfigProblem({ ...env, WAFEQ_API_KEY: "pk_live_abc" }) ?? "", /pk_test_/);
  assert.match(wafeqConfigProblem({ ...env, WAFEQ_API_KEY: "" }) ?? "", /pk_test_/);
  assert.match(wafeqConfigProblem({ ...env, WAFEQ_ENV: "live" }) ?? "", /WAFEQ_ENV/);
  assert.match(wafeqConfigProblem({ ...env, WAFEQ_CLIENT_SECRET: "" }) ?? "", /WAFEQ_CLIENT_SECRET/);
});

test("authorize URL goes to the sandbox with state and an S256 challenge", () => {
  const url = new URL(buildAuthorizeUrl({ clientId: "id", redirectUri: env.WAFEQ_REDIRECT_URI, state: "s1", verifier: "v1" }));
  assert.equal(url.origin + url.pathname, "https://einvoicing.wafeq.com/sandbox/oauth/authorize");
  assert.equal(url.searchParams.get("scope"), "invoices:write invoices:read taxpayer:read");
  assert.equal(url.searchParams.get("state"), "s1");
  assert.equal(url.searchParams.get("grant_label"), "NOA");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("code_challenge"), createHash("sha256").update("v1").digest("base64url"));
});

test("only the taxpayer details are kept from the token response", () => {
  const connection = wafeqTokenConnection({
    taxpayer_id: "txpay_1", grant_id: "tgr_1", tin: "1000000001", taxpayer_name: "Buyer", scope: ["a", "b"],
    access_token: "wat_secret", refresh_token: "wrt_secret",
  });
  assert.deepEqual(connection, { taxpayer_id: "txpay_1", grant_id: "tgr_1", tin: "1000000001", taxpayer_name: "Buyer", scope: "a b" });
  assert.equal(wafeqTokenConnection({ access_token: "wat_secret" }), null);
});
