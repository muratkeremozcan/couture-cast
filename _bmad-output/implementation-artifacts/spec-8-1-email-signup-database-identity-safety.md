---
title: 'Story CC-8.1: Email signup and database identity safety'
type: bugfix
ticket: '8-1-email-signup-database-identity-safety'
created: '2026-12-01'
status: done
baseline_revision: '88a95ddaf2e6e80b81cf2b155e0c574cc979be58'
route: full
route_source: auto
risk: high
review: thorough
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/planning-artifacts/epics.md'
  - '_bmad-output/implementation-artifacts/epic-8-context.md'
  - '_bmad-output/implementation-artifacts/spec-6-17-google-sign-in.md'
  - '_bmad-output/test-artifacts/test-design/cc81-email-signup-identity-safety-test-design.md'
---

<frozen-after-approval reason="human-owned intent - do not modify unless human renegotiates">

## Intent

**Problem:** `POST /api/v1/auth/signup` takes `{email, birthdate}` with no proof of the address and
creates the user, profile and comfort profile at once, so anyone can claim an address first and
choose its birthdate. Separately, `private.current_app_user_id()` maps any JWT with a verified
email to the `User` row carrying that address, so an identity can resolve to a row another
identity owns.

**Approach:** Email signup moves onto the 6.17 verified-identity routes: the email code is
verified first, then the birthdate goes to `POST /api/v1/auth/signup/federated` with the
bearer, exactly as Google does. The unauthenticated route is deleted. A nullable unique
`User.auth_user_id` binds each row to one Supabase Auth identity; RLS and the API resolve the
app user through that binding, and the email lookup in the RLS function is removed.

## Boundaries & Constraints

**Always:** the address and the identity come from the verified bearer, never the body; every
account created through signup is bound to the identity that verified it; an unbound row is
claimed by its address's verified owner on first sign-in, and a row bound to another identity
is refused (API 401, RLS resolves nothing); age gate outcomes stay the 6.17 ones (adult active,
13 to 15 pending guardian consent, under 13 refused with the Auth identity deleted); logs carry
no address, birthdate or token.

**Never:** a Supabase custom access token hook or any hosted Supabase setting (RULES); a new
signup endpoint; a rename of the `federated` route paths; rewriting birthdates on legacy rows
(see decisions); any CC-8.x scope (CC-8.6 test data hygiene, CC-8.7 contract reliability).

## Decisions (owner delegated, safest product-and-privacy choice)

1. Delete `POST /api/v1/auth/signup` and `AuthService.signUp`; an unauthenticated call answers
   404 and writes nothing. No app build in a store calls it, so no compatibility shim.
2. Binding: ownership invariant over an auth hook (hooks need hosted config). Column is TEXT so a
   non-UUID `sub` never raises inside a policy. `current_app_user_id()` = `app_user_id` claim,
   `app_metadata.app_user_id`, the row whose `auth_user_id` = `sub`, else `sub`.
3. Backfill links a row only where exactly one row and exactly one live, non-anonymous Auth user
   with a confirmed email share the lowercased address; it runs only when `auth.users` exists.
   Every other row stays unbound until its verified owner signs in (claim on first sign-in).
4. Email signup and email sign-in both send a verified identity with no account to the finish
   step (`needs_birthdate`), the same rule Google already follows, so one finish step owns the
   birthdate and every outcome. The signup screen loses its birthdate field and guardian section.
5. Residual, recorded: a legacy row pre-registered through the old route keeps the birthdate its
   creator typed when the real owner claims it. No AC covers rewriting it; the row's owner can
   only be identified by the address, which the claim now proves.
6. Hosted k6 load runs (`k6-load.yml`, manual, preview or production) need a verified identity
   per signup, which means a Supabase service-role key in the job. No service-role secret is
   added: a hosted run fails fast naming the missing variables, and the localhost PR smoke
   (`k6-smoke-prs.yml` on local Supabase) keeps the signup SLO. Adding a scoped key is on the
   coordinator's post-pause list (test design, "Recorded decision: hosted k6 load runs").
7. Web routes a verified identity to the finish step with client routing, so the guest
   preview birthdate held in page memory (6.16 D2) fills the question; the birthdate is never
   written to browser storage.

8. Coordinator decision 2026-12-01: guardian invitation and accept (AC7) and password
   pre-registration (AC8) join this story. Invite needs the teen's verified bearer and still
   returns the link to that teen; accept needs a verified bearer for the invited address, takes
   the address lock and applies the ownership invariant before consent is granted.
9. AC8 is app-side: on every first binding of a row to an Auth identity (signup create, attach
   to an unbound row, sign-in claim, guardian accept) the identity gets a random password through
   the user-scoped `PUT /auth/v1/user` with the owner's own bearer, which also ends every other
   session, and `POST /auth/v1/logout?scope=others` with the same bearer repeats that, before the
   binding commits. The Admin `PUT /auth/v1/admin/users/{id}` form was dropped: it has no session
   to keep and ended the owner's session too (GoTrue v2.183.0, found by the k6 smoke on PR 339).
   The random value carries each character class so a `password_requirements` setting cannot
   refuse it. Any non-2xx or unreachable Auth fails closed (503, nothing bound). Members never sign in with passwords,
   so no legitimate flow loses one; identities the operators provision with a password carry
   `app_metadata.provisioned_by = 'couturecast-ops'` (service-role only) and are skipped. The
   rule reads no `auth.users`, so it behaves the same on hosted, local, CI and pg17 lanes.
10. Local `supabase/config.toml` turns `[auth.email] enable_confirmations` on, as hosted has it,
    so the password pre-registration is reproducible locally (TEA verified email-code signup and
    sign-in still verify with type `email`).

11. A session whose JWT `amr` lists only `password` never acts for a member: the API refuses
    it (401) on every identity read and the RLS identity function does not resolve the binding
    for it. Service-provisioned identities (`provisioned_by`, `app_user_id`, a role in
    app_metadata) are exempt. This closes the window between the owner confirming the address
    and finishing signup, and the access JWTs a logout leaves valid until they expire (Codex
    review, blockers 1 and 2).

12. Post-pause (coordinator list): the hosted production synthetic member needs one
    `scripts/ops/provision-prod-synthetic-member.mjs --apply` rerun after deploys resume, so its
    Auth user gains `app_metadata.provisioned_by = 'couturecast-ops'` and its password session
    keeps working under decision 11. Hosted k6 load runs wait on decision 6.

## I/O & Edge-Case Matrix

| Scenario                     | Input / State                                 | Expected                                      |
| ---------------------------- | --------------------------------------------- | --------------------------------------------- |
| Pre-registration             | `POST /auth/signup` no bearer                 | 404, no User/profile/comfort row              |
| Email adult                  | verified email bearer, adult birthdate        | 201 active, row bound to identity             |
| Email teen                   | 13 to 15                                      | 201 pending_guardian_consent, guardian step   |
| Email under 13               | under 13                                      | 403 `underage`, Auth identity deleted, no row |
| Existing row, other identity | row bound to B, bearer C same address         | GET/POST 401, row unchanged                   |
| Legacy unbound row           | row unbound, owner signs in                   | bound to owner, sign-in works                 |
| Identity owns other row      | A bound to R1, verified address of R2         | 401, nothing bound                            |
| RLS foreign binding          | JWT verified email X, sub C, row X bound to B | function returns C (no row)                   |
| RLS non-UUID sub             | `sub` = 'not-a-uuid'                          | no error, no row                              |

</frozen-after-approval>

## Code Map

- `packages/db/prisma/schema.prisma` `User.auth_user_id String? @unique`.
- `packages/db/prisma/migrations/20261202120000_bind_user_auth_identity/migration.sql` column,
  unique index, guarded backfill, new `private.current_app_user_id()`.
- `apps/api/src/modules/auth/auth.controller.ts`, `auth.service.ts` delete `signUp`; `createAccount`
  binds; `ownedAddressRow` enforces the invariant for GET/POST federated; `attachProfile` binds.
- `apps/api/src/modules/auth/access-token-identity.service.ts` `resolveUserIdFromDb` requires the
  binding or claims a null one (`claimUnboundRow`).
- `apps/api/src/contracts/http.ts`, `packages/api-client/src/contracts/http/auth.ts`, generated
  client, `docs/http.openapi.json` drop `SignupInput` and the route; describe the federated routes
  as any verified identity.
- Web: `lib/web-session.ts` (`verifyWebOtp` answers `needs_birthdate`; identity carries provider),
  `app/components/email-code-form.tsx` (shared by signin and signup), `app/signin/page.tsx`,
  `app/signup/signup-form.tsx`, `app/signup/finish/finish-signup-form.tsx`, delete
  `submitWebSignup` from `lib/signup.ts`.
- Mobile: `src/lib/native-session.ts`, `src/features/signup/email-code-form.tsx`,
  `app/signin.tsx`, `src/features/signup/signup-screen.tsx`,
  `src/features/signup/finish-signup-screen.tsx`, `src/lib/signup.ts`.
- `packages/utils/src/federated-signin/strings.ts` `finishIntroEmail` in ten locales.
- Tests (TEA): pg17 integration, RLS harness binding and identity-binding spec, migration spec,
  Playwright helpers/specs, k6, Maestro and native runner scripts, test-store scripts.

## Tasks & Acceptance

**Execution:**

- [x] schema + migration -- binding and RLS function -- AC5
- [x] API service, identity service, controller, contracts, regenerated client -- AC1-3, AC5
- [x] web and mobile email code flow, finish copy, unit tests -- AC4
- [ ] TEA: integration, RLS, migration, Playwright, Maestro, k6, scripts callers -- AC6
- [ ] sprint-status done, ledger closure (6.17 spec out-of-scope line), learning path Step 104

**Acceptance Criteria:** epics.md CC-8.1 AC1 to AC6, unchanged.

## Implementation Notes

- Email signup and sign-in share one email code form per client
  (`apps/web/src/app/components/email-code-form.tsx`,
  `apps/mobile/src/features/signup/email-code-form.tsx`). `verifyWebOtp` and `verifyNativeOtp`
  answer `needs_birthdate` for a verified address with no account, and both doors route it to
  the finish step (decision 4).
- The finish step reads `app_metadata.provider` from the session: an `email` identity shows
  `finishIntroEmail` and the Email label in place of the Google copy (ten locales). The web
  finish step now fills the preview birthdate on any `from=preview` visit, as the old signup
  form did; mobile already did.
- The signup heading and intro in ten locales now describe the code-then-birthdate order;
  `signupCreated` is removed with the screen state that used it.
- `claimUnboundRow` runs outside a transaction (a unique violation aborts a Postgres
  transaction); inside the signup lock, `ownedAddressRow` checks the identity's existing
  binding before it writes one.
- Unit fixtures that mapped an email to a row now bind the row to the stubbed identity
  (moderation role specs, community sync and realtime A02).
- AC7: `POST /api/v1/guardian/invitations` resolves the bearer and requires it to be the
  teenId; `POST /api/v1/guardian/accept` reads the verified bearer, requires its address to be
  the invited one (403), takes the `user_email:` lock and binds the guardian row through
  `GuardianService.bindGuardianRow` (the same ownership invariant) before consent is granted.
  Web and native accept screens prove the address with the shared email code form first.
- AC8: `apps/api/src/modules/auth/pre-registered-password.ts`; `SUPABASE_AUTH_ADMIN` moved to
  the global `AuthStateModule` so the identity service and the guardian service can use it.
- `guardian.service.acceptance.spec.ts` matched the Story 6.5 `**/*.acceptance.spec.ts`
  exclusion and never ran in a default unit run; renamed to
  `guardian.service.accept-invitation.spec.ts`.

## Plan Change Log

## Review Triage Log

**Pass 2, Codex (owner-assigned reviewer) on 0c4cf63fd plus the AC7/AC8 working tree.** 2
blockers, 5 major, 1 minor; findings in `backlog-coord/8.1-review.md`.

| #   | Finding                                                                              | Verdict | Action                                                 |
| --- | ------------------------------------------------------------------------------------ | ------- | ------------------------------------------------------ |
| B1  | A password session opened after the owner confirms could finish signup first         | patch   | decision 11: password-only sessions refused by the API |
| B2  | A pre-logout password JWT could read bound rows through RLS until expiry             | patch   | decision 11 in `private.current_app_user_id()`         |
| M3  | Backfilled bindings keep a confirmed pre-registered password                         | patch   | closed by decision 11                                  |
| M4  | Session bridge sends a verified guardian without an account away from the invitation | patch   | `/guardian/accept` exempt from the finish resume       |
| M5  | A concurrent sign-in claim to the same identity made guardian accept answer 401      | patch   | accept and finish treat that row as bound              |
| M6  | Two Admin calls inside a 5 s guardian transaction                                    | patch   | 10 s wait, 20 s timeout                                |
| M7  | Synthetic member provisioning lacks `provisioned_by`                                 | TEA     | script sets the marker                                 |
| m8  | Concurrent signup test asserts only the row count                                    | TEA     | assert status and kept birthdate                       |

**Pass 1, independent review (fable subagent, high effort) of b83a7fe7a.** 3 major, 8 minor;
no blocker in the changed logic.

| #    | Finding                                                                                                             | Verdict      | Action                                                                               |
| ---- | ------------------------------------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------ |
| 1    | `public."User"` has no RLS and keeps Supabase default client grants, so an anon-key client could set `auth_user_id` | patch        | migration revokes client grants and enables RLS; TEA adds the RLS proof              |
| 2    | Unauthenticated guardian invite plus token accept creates a row for an unproven guardian address                    | out of scope | sent to coordinator; latent while the guardian policy is off                         |
| 3    | Password signup may pre-create an unconfirmed Auth user that the owner's code later confirms                        | out of scope | sent to coordinator; needs a hosted GoTrue check and Auth settings RULES forbid here |
| 4    | Cancel and the orphan sweep could delete an identity bound to a row under another address                           | patch        | both keep an identity that owns any row                                              |
| 5    | `attachProfile` overwrote `auth_user_id` without a guard                                                            | patch        | `updateMany` guarded by null or self, 401 otherwise                                  |
| 6    | An unreadable signup status after a spent code read as `denied`                                                     | patch        | `unavailable` on web and native                                                      |
| 7    | Web email verify left a stale Google finish marker and wrote none                                                   | patch        | verify clears it; the form writes `{from, door}` on `needs_birthdate`                |
| 8-11 | Test helper cleanup, deployed-smoke key, local verify rate limit, real-session resume assertions                    | TEA          | routed to TEA                                                                        |

## Verification

**Commands:**

- `npx tsc --noEmit -p apps/api` and `apps/web`, `apps/mobile`, `packages/api-client`, `packages/utils` -- 0 errors by code
- `cd apps/api && npx vitest run src/modules/auth` -- green
- `node scripts/integration-postgres.mjs` lane for `apps/api/integration/*signup*` -- green
- `npm run test:rls` on an isolated database -- green
- web and mobile vitest/jest on touched signup, signin, session files -- green
