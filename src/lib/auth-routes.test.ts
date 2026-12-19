import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { allowedAuthRoutes, isAllowedAuthRequest } from "./auth-routes";

const closed = allowedAuthRoutes(false);
const open = allowedAuthRoutes(true);
const allowed = (method: string, path: string, set = closed) =>
  isAllowedAuthRequest(method, path, set);

describe("auth route allowlist", () => {
  it("lets through what the app uses", () => {
    assert.ok(allowed("POST", "/api/auth/sign-in/email"));
    assert.ok(allowed("GET", "/api/auth/get-session"));
    assert.ok(allowed("POST", "/api/auth/two-factor/verify-totp"));
    assert.ok(allowed("get", "/api/auth/ok"));
  });

  it("closes endpoints nothing uses", () => {
    for (const path of [
      "/api/auth/verify-password",
      "/api/auth/request-password-reset",
      "/api/auth/reset-password",
      "/api/auth/reset-password/sometoken",
      "/api/auth/sign-in/social",
      "/api/auth/update-user",
      "/api/auth/delete-user",
      "/api/auth/list-accounts",
      "/api/auth/change-email",
    ]) {
      assert.equal(allowed("POST", path), false, path);
      assert.equal(allowed("GET", path), false, path);
    }
  });

  it("opens only the OAuth endpoints Claude's connector needs", () => {
    assert.ok(allowed("GET", "/api/auth/oauth2/authorize"));
    assert.ok(allowed("POST", "/api/auth/oauth2/token"));
    assert.ok(allowed("POST", "/api/auth/oauth2/consent"));
    for (const path of [
      "/api/auth/oauth2/register", // dynamic registration is off: Claude uses CIMD
      "/api/auth/token", // session JWTs
      "/api/auth/jwks",
      "/api/auth/oauth2/userinfo",
      "/api/auth/oauth2/introspect",
      "/api/auth/oauth2/create-client",
      "/api/auth/oauth2/get-clients",
      "/api/auth/oauth2/get-consents",
      "/api/auth/oauth2/delete-consent",
      "/api/auth/oauth2/continue",
      "/api/auth/admin/oauth2/create-client",
    ]) {
      assert.equal(allowed("POST", path), false, path);
      assert.equal(allowed("GET", path), false, path);
    }
  });

  it("sign-up only while sign-ups are open", () => {
    assert.equal(allowed("POST", "/api/auth/sign-up/email"), false);
    assert.ok(allowed("POST", "/api/auth/sign-up/email", open));
  });

  it("matches the method and the exact path", () => {
    assert.equal(allowed("GET", "/api/auth/sign-in/email"), false);
    assert.equal(allowed("POST", "/api/auth/sign-in/email/"), false);
    assert.equal(allowed("POST", "/api/auth/sign-in/email/x"), false);
    assert.equal(allowed("POST", "/api/auth/sign-in%2Femail"), false);
    assert.equal(allowed("POST", "/api/authsign-in/email"), false);
    assert.equal(allowed("POST", "/sign-in/email"), false);
  });
});
