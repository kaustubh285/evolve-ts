import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  type JWTPayload,
  SignJWT,
} from "jose";
import { GITHUB_OIDC_ISSUER, verifyWorkflowToken } from "./github-oidc";

const pin = {
  repository: "someone/evolve-ts",
  repositoryId: "123456789",
  workflow: ".github/workflows/exercise-details.yml",
  audience: "https://evolve.example.com",
};

// Stand-ins for GitHub's signing key and published key set.
const github = await generateKeyPair("RS256");
const stranger = await generateKeyPair("RS256");
const keys = createLocalJWKSet({
  keys: [{ ...(await exportJWK(github.publicKey)), kid: "gh", alg: "RS256" }],
});

const good = {
  repository: pin.repository,
  repository_id: pin.repositoryId,
  ref: "refs/heads/main",
  event_name: "schedule",
  workflow_ref: `${pin.repository}/${pin.workflow}@refs/heads/main`,
};

async function token(
  claims: JWTPayload = good,
  opts: {
    key?: CryptoKey;
    issuer?: string;
    audience?: string;
    issuedAt?: number;
  } = {},
) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: "gh" })
    .setIssuer(opts.issuer ?? GITHUB_OIDC_ISSUER)
    .setAudience(opts.audience ?? pin.audience)
    .setIssuedAt(opts.issuedAt)
    .setExpirationTime("1h")
    .sign(opts.key ?? github.privateKey);
}

describe("verifyWorkflowToken", () => {
  it("accepts the scheduled and the manual run of the workflow on main", async () => {
    for (const event_name of ["schedule", "workflow_dispatch"]) {
      const claims = await verifyWorkflowToken(
        await token({ ...good, event_name }),
        pin,
        keys,
      );
      assert.equal(claims?.repository, pin.repository, event_name);
    }
  });

  it("refuses anything else", async () => {
    const now = Math.floor(Date.now() / 1000);
    const bad: [string, Promise<string>][] = [
      ["another repo", token({ ...good, repository: "someone/fork" })],
      [
        "a new repo under the same name",
        token({ ...good, repository_id: "987654321" }),
      ],
      ["a pull request ref", token({ ...good, ref: "refs/pull/1/merge" })],
      ["another branch", token({ ...good, ref: "refs/heads/feature" })],
      ["a pull_request event", token({ ...good, event_name: "pull_request" })],
      ["a push event", token({ ...good, event_name: "push" })],
      [
        "another workflow",
        token({
          ...good,
          workflow_ref: `${pin.repository}/.github/workflows/other.yml@refs/heads/main`,
        }),
      ],
      [
        "the workflow from another branch",
        token({
          ...good,
          workflow_ref: `${pin.repository}/${pin.workflow}@refs/heads/feature`,
        }),
      ],
      ["another audience", token(good, { audience: "https://other.example" })],
      ["another issuer", token(good, { issuer: "https://evil.example" })],
      ["a key that isn't GitHub's", token(good, { key: stranger.privateKey })],
      ["a token minted long ago", token(good, { issuedAt: now - 30 * 60 })],
      ["missing claims", token({})],
    ];
    for (const [what, t] of bad)
      assert.equal(await verifyWorkflowToken(await t, pin, keys), null, what);
    assert.equal(await verifyWorkflowToken("not-a-jwt", pin, keys), null);
  });
});
