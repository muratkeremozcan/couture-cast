# CC-8.1 Email signup and database identity safety: test design

Updated: 2026-12-01. Draft written before the builder froze the spec; TEA rulings at the end
track the decisions the spec makes.

Story: `_bmad-output/planning-artifacts/epics.md` CC-8.1. Spec:
`_bmad-output/implementation-artifacts/spec-8-1-email-signup-database-identity-safety.md`.

## Code facts the plan relies on

- `POST /api/v1/auth/signup` (`auth.controller.ts`) takes `{email, birthdate}` with no guard;
  `AuthService.signUp` creates `User`, `UserProfile` and `ComfortPreferences` in one transaction
  under the lowercased-address lock.
- The federated routes (`GET/POST/DELETE /api/v1/auth/signup/federated`) read the verified
  identity with `readVerifiedSupabaseIdentity`, which has no test-token bypass by design.
- `private.current_app_user_id()` (migration `20260420113000`) resolves: `app_user_id` claim,
  `app_metadata.app_user_id`, then the verified-email lookup on `public."User"`, then `sub`.
- `packages/db/test/rls/harness.ts` `buildClaims` sets `sub` to a random UUID plus a verified
  email. Every actor in the RLS matrix resolves through the email lookup AC5 removes.
- The CI RLS job (`pr-checks.yml`, "Provision Supabase-compatible roles and auth schema") runs
  stock PostgreSQL with a stub `auth` schema that holds only `auth.jwt()`. There is no
  `auth.users`.
- `AccessTokenIdentityService.resolveUserIdFromDb` maps a verified email to a `User` row on the
  API side as well.
- About 25 Playwright helpers and specs seed accounts through unauthenticated
  `POST /api/v1/auth/signup`, including `@deployed-smoke` specs that run against hosted deploys.
- The local Playwright lanes start a full local Supabase (`start-local-supabase`), and the
  real-session lane reads email codes from Mailpit.

## Risk register

| ID  | Risk                                                                                                      | AC     | Score (P x I) |
| --- | --------------------------------------------------------------------------------------------------------- | ------ | ------------- |
| R1  | An unauthenticated caller pre-registers someone else's address and birthdate                              | 1      | 3 x 3 = 9     |
| R2  | The bearer signup changes an age gate outcome (adult, pending teen, under 13)                             | 2      | 2 x 3 = 6     |
| R3  | A request without the address's verified identity changes an existing row or birthdate                    | 3      | 3 x 3 = 9     |
| R4  | A client stores the birthdate before the code is verified, or strands a verified identity with no account | 4      | 2 x 3 = 6     |
| R5  | RLS resolves a row bound to another auth identity through the verified email                              | 5      | 3 x 3 = 9     |
| R6  | Rows with no bound auth identity (legacy members, guardian acceptance rows) lose access                   | 5, 6   | 3 x 3 = 9     |
| R7  | Test seeding breaks across the Playwright suites, including deployed smoke                                | 6      | 3 x 2 = 6     |
| R8  | The new migration fails on the CI stub database (no `auth.users`)                                         | 5      | 2 x 3 = 6     |
| R9  | Concurrent bearer signups for one identity create two accounts                                            | 2      | 2 x 3 = 6     |
| R10 | Logs or telemetry carry the address, birthdate or bearer                                                  | 1 to 4 | 1 x 3 = 3     |
| R11 | The API maps by verified email while RLS maps by bound identity, so the two disagree                      | 5      | 2 x 3 = 6     |

## Scenario catalog

Owners: TEA writes the integration, RLS, migration, Playwright and Maestro specs and the
seeding helper. The builder writes the API, migration, web and native code and their unit
and component tests; TEA reviews them.

### P0: API over real HTTP on the pg17 harness (R1 to R3, R9, R10)

New spec `apps/api/integration/email-signup-identity.integration.spec.ts`, built like
`federated-signup.integration.spec.ts`: Nest app on loopback HTTP, Supabase `/auth/v1/user`
doubled at the fetch boundary, races forced with held promises.

| ID         | Given / when                                                                                                                        | Then                                                                                                                            |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 8.1-INT-01 | No bearer, `{email, birthdate}`                                                                                                     | 401; zero `User`, `UserProfile`, `ComfortPreferences` rows for the address in any case                                          |
| 8.1-INT-02 | Bearer whose identity has no verified email evidence                                                                                | Refused; zero rows                                                                                                              |
| 8.1-INT-03 | Pre-registration attempt: unauthenticated signup for victim address, then the victim verifies and signs up with their own birthdate | First call leaves zero rows; second creates one account carrying the victim's birthdate and bound to the victim's auth identity |
| 8.1-INT-04 | Verified adult bearer                                                                                                               | 201 `active`; rows created; address taken from the identity; `auth_user_id` bound                                               |
| 8.1-INT-05 | Verified teen 13 to 15, guardian policy on and off                                                                                  | Same outcomes as the current flow (`pending_guardian_consent` with policy on)                                                   |
| 8.1-INT-06 | Verified under-13 bearer                                                                                                            | 403 `underage`; zero rows; Auth identity handled per spec ruling                                                                |
| 8.1-INT-07 | Row exists for victim; verified identity of another address posts a birthdate naming the victim                                     | Victim `User`, `UserProfile` (birthdate, preferences, `updated_at`) and `ComfortPreferences` unchanged                          |
| 8.1-INT-08 | Row with birthdate exists; owner bearer posts a different birthdate                                                                 | Conflict; birthdate unchanged                                                                                                   |
| 8.1-INT-09 | Guardian acceptance row with no profile; a request without that address's identity                                                  | Row unchanged; the owner's verified identity still attaches the profile                                                         |
| 8.1-INT-10 | Three concurrent signups from one verified identity, case variants of the address                                                   | Exactly one account                                                                                                             |
| 8.1-INT-11 | Every case above                                                                                                                    | Captured logs and telemetry hold no address, birthdate or bearer                                                                |

### P0: RLS identity binding (R5, R6, R8, R11)

New spec `packages/db/test/rls/identity-binding.spec.ts` on the shared scenario harness.

| ID         | Given / when                                                                           | Then                                                                             |
| ---------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 8.1-RLS-01 | JWT with verified email equal to row A's email and a `sub` bound to no row or to row B | `private.current_app_user_id()` is not A's id; A's private rows are not readable |
| 8.1-RLS-02 | `sub` equal to A's bound auth identity                                                 | Returns A's id                                                                   |
| 8.1-RLS-03 | `app_user_id` claim present                                                            | Claim wins, unchanged behavior                                                   |
| 8.1-RLS-04 | `pg_get_functiondef` of the function                                                   | No reference to `email`                                                          |
| 8.1-RLS-05 | Unverified email claim                                                                 | Unchanged denial (existing `identity-and-admin.spec.ts` case)                    |

The harness binds each seeded actor's `sub` to its row. Matrix assertions stay byte-identical;
only the fixture changes. A migration spec proves the migration applies on the stub-auth
database and keeps existing rows.

### P0: reordered email signup on real clients (R4)

| ID         | Lane                                        | Then                                                                                                                                                                  |
| ---------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 8.1-E2E-01 | Playwright real-session, web `/signup`      | Code requested, read from Mailpit and verified before any birthdate request; the network log shows no `POST /api/v1/auth/signup` before verify; adult lands signed in |
| 8.1-E2E-02 | Same, teen                                  | Guardian step shows; account pending                                                                                                                                  |
| 8.1-E2E-03 | Same, under 13                              | Refusal copy; no account                                                                                                                                              |
| 8.1-E2E-04 | Same, verified then reload before birthdate | Resumes at the birthdate step (`needs_birthdate`)                                                                                                                     |
| 8.1-MOB-01 | Maestro email signup flow                   | Same order on native; runs in its existing lane                                                                                                                       |

Component tests (builder): web `signup-form` and native `signup-screen` assert the call order
with doubles and that a failed verify sends no birthdate.

### P1: seeding helper and caller migration (R7)

One helper in `playwright/support/helpers/` creates a confirmed Auth user through the Supabase
Admin API, mints a real session (`generateLink` then `verifyOtp` with the token hash), and calls
the bearer signup. Every current caller moves to it. The deployed-smoke callers use the same
helper with the hosted service role from CI secrets; they cannot run until deploys resume
after 2026-12-30, and the spec records that.

### Regression (AC6)

Run unchanged: `packages/db/test/rls/*`, `federated-signup.integration.spec.ts`,
`guardian-*.integration.spec.ts`, `auth-signup-email-case.integration.spec.ts` (moved to the
bearer path), `guardian-consent-lifecycle.spec.ts`, `guardian-consent-ui.spec.ts`,
`google-sign-in-real-session.spec.ts`, `web-session.google.test.ts`,
`native-session.google.test.ts`, `maestro/google-sign-in/*`.

## Seeded-defect proofs

Each P0 spec is shown red against a seeded defect in a throwaway worktree before sign-off:
restore the unguarded signup (INT-01, INT-03 red), restore the email lookup in the function
(RLS-01, RLS-04 red), send the birthdate before verify in the web form (E2E-01 red), drop the
address lock (INT-10 red).

## TEA rulings on the spec

Builder design agreed 2026-12-01:

- Binding: nullable unique `User.auth_user_id` TEXT. The function resolves the `app_user_id`
  claim, `app_metadata.app_user_id`, the row whose `auth_user_id` equals `sub`, then `sub`. The
  email lookup is gone. TEXT keeps a non-UUID `sub` from raising inside a policy; RLS-01 adds a
  non-UUID `sub` case.
- Backfill: links existing rows from `auth.users` only under a `to_regclass('auth.users')`
  guard, one confirmed Auth user and one row per lowercased address. MIG-01 applies the
  migration on the stub-auth database (guard skips, rows intact). MIG-02 creates a minimal
  `auth.users` first and proves one-to-one confirmed matches link while unconfirmed,
  duplicate-address and unmatched rows stay null.
- API parity (R11): account creation writes `auth_user_id` from the verified identity.
  Email-mapped sign-in claims a null link and refuses a row linked to another Auth identity.
  Added 8.1-INT-12 (row linked to identity B, verified identity C with the same address is
  refused on a member route, row unchanged) and 8.1-INT-13 (a null link is claimed by the first
  verified sign-in, and a second identity is refused afterwards).
- Endpoint: email signup reuses `GET` then `POST /api/v1/auth/signup/federated`.
  `POST /api/v1/auth/signup` and `AuthService.signUp` are deleted, so INT-01 expects 404 and
  zero rows. The POST body carries only the birthdate, so INT-07 proves another identity can
  only ever touch its own address. `auth-signup-email-case.integration.spec.ts` moves to the
  federated service path with the same assertions.
- Under 13 on the email path deletes the Auth identity, as Google does (INT-06).
- Seeding (R7): the helper mints a real session and calls `POST /signup/federated`.

Residual recorded for the spec: a legacy row created through the old unauthenticated route
before this story keeps its stored birthdate when the real owner claims it. No acceptance
criterion covers rewriting legacy rows.

## Test inventory and status (TEA, 2026-12-01)

| Lane                       | Spec                                                                                                                                | Result on the isolated stack                                                                                                                                           |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RLS (stub-auth pg17)       | `packages/db/test/rls/*`, `rls/identity-binding.spec.ts`                                                                            | 104/104 with the migration spec; the old email-lookup function turns 4 binding tests red                                                                               |
| Migration                  | `packages/db/test/auth-user-binding-migration.spec.ts`                                                                              | 3/3: guard skips without `auth.users`, one-to-one confirmed links only, unique binding                                                                                 |
| API integration (pg17)     | `federated-signup.integration.spec.ts` 8.1 block (INT-01, 03, 04, 06 to 10, 12 to 14), `auth-signup-email-case.integration.spec.ts` | 96/96                                                                                                                                                                  |
| API integration, full tier | `apps/api/integration`                                                                                                              | green after two stub fixes: `community-sync-http` and `community-realtime` A02 stubbed `/auth/v1/user` without `id`, which the binding now refuses before the database |
| Real-session Playwright    | `playwright/tests/email-signup-real-session.spec.ts` (E2E-01 to 04)                                                                 | CI real-session lane                                                                                                                                                   |
| Maestro, PR Android lane   | `maestro/guest-preview-conversion.yaml` and its verify step: address, code, finish step with the preview birthdate, account         | CI; `scripts/ci/maestro-signed-out-lane.test.mjs` now expands the shared form's door-templated testIDs                                                                 |
| Seeding                    | `playwright/support/helpers/verified-signup.ts`, `scripts/lib/verified-signup.mjs`, k6 `signUp()`                                   | helper proven against a real local Supabase Auth (session reads back 200, same Auth id, confirmed)                                                                     |

### Recorded decision: hosted k6 load runs

`k6-load.yml` (manual, preview or production) now needs a verified identity per signup, which
means a Supabase service-role key in the job. The repository holds no Supabase secret today.
Putting a production service-role key into GitHub Actions widens its exposure, and production
writes from test lanes are already ruled out for the prod status lane (owner 2026-11-20). Safest
choice: no service-role secret is added in this story; a hosted run fails fast naming the
missing variables, and the localhost PR smoke (`k6-smoke-prs.yml`, local Supabase) keeps the
signup SLO measured on every PR. Hosted load runs cannot run before deploys resume after
2026-12-30 in any case; enabling them (preview only, through a GitHub Environment scoped
secret) is listed for the coordinator's post-pause list.

### Recorded decision: deployed-smoke lanes (review item 9)

The `@deployed-smoke` specs that seed a fresh member (age gate, comfort preferences, location
search, ritual, premium, wardrobe upload, community preview) now mint a verified identity with
the target project's service-role key, and `rwf-e2e.yml` passes none to the preview or
production lanes. Same ruling as the k6 load runs: no service-role key is added to GitHub in
this story, the helper fails fast naming the missing variables, and those lanes are already
expected red while Vercel is paused (RULES step 7). For the post-pause list: preview lanes get
a GitHub Environment scoped secret; production smoke must not create members at all (prod lane
is read-only, owner 2026-11-20), so its seeded specs move to the provisioned prod synthetic
member or stay off production.

### Review items 8, 10, 11 (TEA files)

- 8: `verified-signup.ts` deletes the Auth user it created when the token, `verifyOtp` or the
  finish fails; `verified-signup.spec.ts` proves each path and that a created account keeps it.
- 10: local `supabase/config.toml` `token_verifications` raised from 30 to 2000 per 5 minutes;
  every seeded member spends one verification from one loopback IP per shard. Local and CI
  stacks only.
- 11: 8.1-E2E-03 pins the under-13 copy; 8.1-E2E-04 leaves for `/` and proves the session
  bridge returns the person to `/signup/finish?door=signup`.
- Review 1: 8.1-RLS-05/06 prove no client role reads or writes `"User"` (RLS on, no grant);
  re-granting the old privileges turns both red.
- Review 4: 8.1-INT-15 (Cancel) and the sweep case keep an identity bound under another
  address; the controls still delete a true orphan.

## Addendum: AC7 guardian acceptance and AC8 password pre-registration (2026-12-01)

The review found two more ways to take an address before its owner proves it; the coordinator
added both to CC-8.1.

| ID         | Lane                             | Given / when                                                                                                                      | Then                                                                                                                      |
| ---------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 8.1-G-01   | pg17 HTTP, policy required_13_15 | invite with no bearer                                                                                                             | 401, no invitation, no token in the body                                                                                  |
| 8.1-G-02   | same                             | invite with a bearer that resolves to another member                                                                              | refused, no invitation                                                                                                    |
| 8.1-G-03   | same                             | accept with no bearer                                                                                                             | 401, no `User` row, no consent                                                                                            |
| 8.1-G-04   | same                             | accept with a verified identity of another address                                                                                | 403, no `User` row, no consent, invitation still pending                                                                  |
| 8.1-G-05   | same                             | accept by the invited address's verified identity, no row yet                                                                     | row created bound to that identity, consent granted                                                                       |
| 8.1-G-06   | same                             | accept by the owner when the address has an unbound row                                                                           | row claimed, consent granted                                                                                              |
| 8.1-G-07   | same                             | accept when the address's row is bound to another identity                                                                        | 401, nothing granted                                                                                                      |
| 8.1-G-08   | same                             | accept by an identity bound to another row                                                                                        | 401, nothing granted                                                                                                      |
| 8.1-P-01   | pg17 HTTP, Admin doubled         | first binding (signup, attach, sign-in claim, guardian accept)                                                                    | PUT admin user with a random password and logout scope=others, log `pre_registered_password_retired`, nothing else logged |
| 8.1-P-02   | same                             | Admin unreachable or non-2xx on either call                                                                                       | 503, nothing bound, no consent                                                                                            |
| 8.1-P-03   | same                             | identity with `app_metadata.provisioned_by = couturecast-ops`                                                                     | no Admin call, binding proceeds                                                                                           |
| 8.1-P-04   | same                             | an already bound identity signs in again                                                                                          | no Admin call                                                                                                             |
| 8.1-E2E-05 | real-session                     | attacker password-signs-up the victim address, victim proves it by code, attacker's password works in the window, victim finishes | attacker's password, refresh token and access token all fail; the owner's session survives                                |
| 8.1-E2E-06 | real-session                     | the guardian opens the invite link, proves the invited address by code, accepts                                                   | consent granted; a different verified address is refused                                                                  |

Local Auth now runs with `enable_confirmations = true`, as hosted does; B reproduces on that
setting and could not be reproduced with it off.

### Recorded decision: no new Maestro guardian flow

AC7 asks for API integration with the guardian consent policy on, which
`apps/api/integration/guardian-accept-identity.integration.spec.ts` (8.1-G-01 to G-08, P-01 to
P-04) covers. AC6's Maestro clause covers the reordered email signup, which the PR Android
lane's guest preview conversion flow already drives. The native accept screen's new email-code
step stays on the builder's component tests; a Maestro guardian accept flow would need a second
runner-orchestrated code read on a PR lane already close to the 20-minute ceiling.

AC8 signup path: 8.1-INT-04 asserts the password retirement on a first binding and 8.1-INT-16
the 503 fail-closed with nothing created; the Admin doubles throw what the real client throws
(`ServiceUnavailableException`).
