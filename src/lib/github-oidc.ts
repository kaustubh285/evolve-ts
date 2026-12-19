// Checks a GitHub Actions OIDC token: proof that a request comes from one workflow, on
// the main branch of one repository, with no shared secret. GitHub signs the token; we
// check the signature against GitHub's published keys, then every claim that pins it
// to that workflow. Used by the exercise-details Action (docs/exercise-details.md).

import {
  createRemoteJWKSet,
  type JWTPayload,
  type JWTVerifyGetKey,
  jwtVerify,
} from "jose";

export const GITHUB_OIDC_ISSUER = "https://token.actions.githubusercontent.com";

// Fetched once, then cached by jose (and refetched when GitHub rotates keys).
const githubKeys = createRemoteJWKSet(
  new URL(`${GITHUB_OIDC_ISSUER}/.well-known/jwks`),
);

export type WorkflowPin = {
  /** "owner/repo" */
  repository: string;
  /** GitHub's numeric id for it: a deleted repo's name can be reused, its id can't. */
  repositoryId: string;
  /** The workflow file, e.g. ".github/workflows/exercise-details.yml" */
  workflow: string;
  /** What the token must be for: this app's origin. */
  audience: string;
};

type GithubClaims = JWTPayload & {
  repository?: string;
  repository_id?: string;
  ref?: string;
  event_name?: string;
  workflow_ref?: string;
};

/** Only the scheduled run and the manual "Run workflow" button, never a PR or a push. */
const EVENTS = new Set(["schedule", "workflow_dispatch"]);

/**
 * The token's claims if it was signed by GitHub for exactly this workflow on main,
 * otherwise null. Never throws on a bad token. `keys` is only swapped out by tests.
 */
export async function verifyWorkflowToken(
  token: string,
  pin: WorkflowPin,
  keys: JWTVerifyGetKey = githubKeys,
): Promise<GithubClaims | null> {
  let payload: GithubClaims;
  try {
    ({ payload } = await jwtVerify<GithubClaims>(token, keys, {
      issuer: GITHUB_OIDC_ISSUER,
      audience: pin.audience,
      algorithms: ["RS256"],
      maxTokenAge: "10m", // tokens are minted right before the call
    }));
  } catch {
    return null;
  }
  const main = "refs/heads/main";
  const ok =
    payload.repository === pin.repository &&
    payload.repository_id === pin.repositoryId &&
    payload.ref === main &&
    EVENTS.has(payload.event_name ?? "") &&
    payload.workflow_ref === `${pin.repository}/${pin.workflow}@${main}`;
  return ok ? payload : null;
}
