# Exercise details (GitHub Action)

New exercises (added by the coach through the MCP tools, or with "New exercise" in the logger) start with no instructions or images. Every morning at 06:00 UTC, the **Exercise details** workflow (`.github/workflows/exercise-details.yml`) fills that in through a PR:

1. Asks Evolve (`GET /api/gym/missing-details`) which exercises have no details yet. Names and tracking types only; catalog names are left out, since the next library load fills those in.
2. Skips names already in `src/lib/gym/exercise-mapping.ts`, and names with unusual characters.
3. Shortlists the 8 closest free-exercise-db entries for each (`rankCandidates` in `src/lib/gym/exercise-details.ts`). free-exercise-db is pinned to one commit (`src/lib/gym/free-exercise-db.ts`), for this and for `gym-build-catalog.ts`, so upstream changes only arrive in a reviewed PR.
4. One Claude call (Claude Opus 5.5, low effort, structured output) picks a candidate, or writes 2 to 3 lines by hand where none is the same movement.
5. Adds the picks to the mapping, runs `bun scripts/gym-build-catalog.ts` (images and catalog), then lint, the typecheck and the tests.
6. Opens a PR on `chore/exercise-details` with a table of the picks, their images, and the instruction text D-Terra will show (all text escaped). If that PR is still open, it adds a commit and a comment instead.

Nothing changes in Evolve until the PR is merged and deployed. Then the next library load fills in the details.

## How it's locked down

- **No shared secret between GitHub and Evolve.** The workflow asks GitHub for a signed OIDC token. Evolve (`src/lib/github-oidc.ts`) checks GitHub's signature and that the token is for Evolve's origin, from `EXERCISE_DETAILS_REPOSITORY` and its numeric id `EXERCISE_DETAILS_REPOSITORY_ID` (a deleted repo's name can be reused, its id can't), from this workflow file on `refs/heads/main`, for a scheduled or manual run, and minted in the last 10 minutes. Forks, PRs and other workflows can't get a token that passes. Anything else is `401`.
- **The endpoint is off unless both are set** (`404`).
- **It returns only exercise names and tracking types**: no ids, users, sets, dates or health data. The names do end up in the repo (mapping, PR, the Action's log). Accepted on 19 Dec 2026, since the repo is going private; if it stays public, name exercises with that in mind.
- **Claude's answer is checked, not trusted** (`checkPick`): a match must be one of the candidates it was shown, hand-written lines have limits, and everything is written into the mapping with `JSON.stringify`, so a name can only ever be a string.
- **The workflow can push branches and open PRs, and never merges.** Its checks run before the PR is opened, because PRs opened with the workflow's token don't start CI.

`bun run check:auth-surface` checks that the endpoint refuses no token, a forged token and a cookie.

## Setup (once)

1. **Evolve (the host's environment variables):** `EXERCISE_DETAILS_REPOSITORY=<owner>/evolve-ts` and `EXERCISE_DETAILS_REPOSITORY_ID=<id>` (`gh api repos/<owner>/evolve-ts --jq .id`), then redeploy.
2. **GitHub → Settings → Secrets and variables → Actions → New repository secret:**
   - `EVOLVE_URL`: Evolve's address (`https://...`). A secret, so it stays out of the code and logs.
   - `ANTHROPIC_API_KEY`: a key from the Claude Console.
3. **GitHub → Settings → Actions → General → Workflow permissions:** tick "Allow GitHub Actions to create and approve pull requests".
4. **Actions → Exercise details → Run workflow** to try it now instead of waiting for 06:00.

Without the two secrets the workflow logs "isn't set" and does nothing.

## Running it locally

Without Evolve, from a list:

```sh
echo '[{"name":"Plank","trackingType":"time"}]' > /tmp/ex.json
EXERCISES_FILE=/tmp/ex.json ANTHROPIC_API_KEY=... bun scripts/exercise-details.ts
```

It edits `exercise-mapping.ts` and writes the PR description to `exercise-details-pr.md`. Undo with `git checkout src/lib/gym/exercise-mapping.ts`.

## Good to know

- A wrong pick: change its entry in `exercise-mapping.ts` on the PR's branch, run `bun scripts/gym-build-catalog.ts`, push.
- A closed (not merged) PR: the next run starts fresh from main and proposes those exercises again. To stop that, map the exercise by hand, or delete it in D-Terra.
- GitHub turns scheduled workflows off after 60 days without a commit to the repo. Re-enable it in the Actions tab.
- At most 20 exercises per run, a different window each day, so names whose pick keeps failing can't block the rest. The rest come on later days.
