---
title: 'CC-8.17: Delete my account'
type: feature
ticket: '8-17-delete-my-account'
created: '2026-12-26'
status: done
baseline_revision: 'a67d22579'
route: full
route_source: auto
risk: high
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/planning-artifacts/epics.md'
  - '_bmad-output/project-knowledge/deployment-guide.md'
---

<frozen-after-approval reason="human-owned intent; do not modify unless human renegotiates">

## Intent

**Traces:** Story CC-8.17, criteria 1 to 18, decisions (a) to (h).

**Problem:** A member can leave CoutureCast only by writing to support, and part of that deletion is
manual. Both app stores require deletion that starts in the app.

**Approach:** One endpoint accepts a request confirmed by a fresh email code and detaches the identity
at once. One worker task then deletes the rest in persisted steps, ending with the `User` row. Web,
mobile and a public page share the endpoint.

**Success signal:** the scan of criterion 8 finds only the allowed places, and a second member's rows
and objects are unchanged.

## Boundaries & Constraints

**Always:**

- A step advances only after its work has committed. Every step is safe to repeat.
- Every storage key is in the deletion outbox, or owned by the community sweep, before its row goes.
- Every destructive query is scoped to one member id by exact match.
- Secrets, addresses, member ids and status references stay out of new log lines.

**Never:** data export, deletion of single data types, guardian consent changes beyond criterion 12,
Sign in with Apple, real vendor calls, hosted setting changes, a grace period or undo.

## I/O & Edge-Case Matrix

| ID   | Input / state                                        | Expected behavior                                                         |
| ---- | ---------------------------------------------------- | ------------------------------------------------------------------------- |
| AC3  | Session `amr` has `otp` at most 10 minutes old       | Request accepted                                                          |
| AC3  | Older `otp`, `oauth` or `password` only, or no `amr` | 403 `deletion_code_required`, nothing changes                             |
| AC3  | Wrong or expired code, or Cancel                     | Still signed in, account unchanged                                        |
| AC6  | Same member sends again, or two requests race        | First request returned, same reference and dates                          |
| AC6  | Response lost after commit                           | Client reads the status by its own reference and shows the final screen   |
| AC7  | Supabase Auth down at acceptance                     | Request stands, identity gets 401, worker retries                         |
| AC7  | Old identity tries to sign up or claim a new row     | 401 while its deletion is open                                            |
| AC5  | Stripe customer already gone, or RevenueCat 404      | Counts as done                                                            |
| AC5  | Late Stripe or RevenueCat webhook                    | 200, event recorded without a member, nothing forwarded                   |
| AC10 | Signed upload lands after the request                | Found by the prefix listing and removed before completion                 |
| AC11 | Garment under legal hold                             | Garment, photo and bare `User` stay; state `held`; released hold finishes |
| AC12 | Teen or guardian deletes                             | Links and invitations go, the other person's account stays                |
| AC13 | One request fails on every run                       | Backoff, `account_deletion_stuck` from failure 5, others proceed          |
| AC14 | Unknown status reference                             | 404 with no detail                                                        |

</frozen-after-approval>

## Decisions made while planning

None contradicts the story. Each fills a gap it leaves open.

- **P1. The client creates the reference** (UUID v4) and sends it. The Auth identity is gone once the
  API answers, so a client that lost the answer cannot repeat the call. It can read the public status
  by the reference it already holds.
- **P2. Acceptance is one transaction.** `requestAccountContentErasure` gains a hook that runs inside
  its transaction, so hidden content and the detached identity commit together.
- **P3. Acceptance skips the teen consent lock.** Criterion 1 gives every account this right.
- **P4. The storage step waits at least 2 h 15 min from the request.** That is how long a signed
  upload URL can still write (`STAGED_UPLOAD_RETENTION_MS`). It then lists the member's three folders.
- **P5. The status link carries the reference in the URL fragment**, so it reaches no server log and
  no page-view event.
- **P6. From acceptance, billing webhooks treat the member as unknown.** Otherwise a late
  `customer.subscription.created` would recreate the RevenueCat customer.
- **P7. Rows that name the member without a foreign key** (`EventEnvelope`, `telemetry_events` and
  `JobFailure` JSON) are deleted by exact JSON value. A row the member owned that also names somebody
  else stays without its owner and keeps that person's id, the values that are not text and, in consent
  mail, the fields known to be about that person or the consent. Any other text in it goes.
- **P8. Missing billing secrets do not stop the hosted worker.** It logs a warning at start, and the
  billing step retries. Requiring them at boot would stop photo processing until an operator acts.

Coordinator additions, 2026-12-26 (spec accepted):

- **C1.** A reference another member already used gets a plain 409 that says nothing about that
  request. The public status route is rate limited by client address.
- **C2.** For P7, a row that also names a second member stays, and only the deleted member's value is
  removed from it.
- **C3.** The deletion screen and status page promise two things only: the data is out of view at once,
  and the full deletion finishes within 7 days.
- **C4.** The code age is the `amr` timestamp against server time. A refreshed token keeps the old
  timestamp, so refreshing never renews a confirmation.

Found while building: `CommunityPostSponsorship_end_state_check` required an actor on every ended
link, so SET NULL would have failed. The migration drops that term and keeps the date and reason.

## Code Map

- `apps/api/src/modules/auth/access-token-identity.service.ts`: `claimUnboundRow`,
  `readVerifiedSupabaseIdentity`, `resolveVerifiedIdentity` (trusted `app_user_id` skips the row).
- `apps/api/src/modules/auth/auth.service.ts`: signup under `lockAddress`; it rereads the identity inside.
- `apps/api/src/modules/auth/supabase-auth-admin.ts`: `deleteUser` accepts `user_not_found`.
- `apps/api/src/modules/community/community.repository.ts` `requestAccountErasure`; `community-privacy.ts`
  for guards and `communityPrivacyTransaction`. `community_forget_subject` already deletes push tokens.
- `community-maintenance.service.ts` `settleAccountErasures`: sets `completed_at`, up to 72 hours.
- `apps/api/src/modules/wardrobe/wardrobe-retention.service.ts` `requestDeletion` (reuse for garments) and
  `wardrobe-object-deletion.outbox.ts`. Trap: the outbox drops a key whose row still looks live, so
  My Form and selfie keys are recorded in the transaction that deletes their row.
- `apps/api/src/modules/commerce/`: `premium-entitlement.service.ts`, `stripe-client.ts`,
  `billing-webhook.service.ts`, `billing-reconciliation.service.ts` (the drift pull recreates a
  RevenueCat customer, so the entitlement row goes in the billing step).
- `apps/api/src/workers/wardrobe-maintenance.ts` and `wardrobe.bootstrap.ts`: loop, Redis lock, wiring.
  `scripts/lib/worker-prune.mjs` must keep `stripe` in the wardrobe image.
- `apps/web/src/lib/web-session.ts`, `apps/mobile/src/lib/native-session.ts`: OTP and sign-out.
- `apps/web/src/app/settings/account/page.tsx`,
  `apps/mobile/src/features/settings/settings-destination-screens.tsx`: Account screens.
- `apps/api/integration/helpers/moderation-history-seed.ts` `scanForIdentity`; `privacy-guards.ts`.

## Tasks & Acceptance

**Execution** (tests go first in each task, with bmad-tea loaded):

- [x] T1 `packages/db/prisma`: migration with `AccountDeletionRequest` (reference, nullable `user_id`
      with SET NULL, nullable `auth_user_id`, step, state, attempts, next attempt, last error class, dates;
      RLS on, no client grants); drop the `AuditLog` foreign key; SET NULL on both sponsorship keys.
- [x] T2 `packages/api-client/src/contracts/http/account-deletion.ts`: `GET` and `POST
/api/v1/account/deletion`, `POST /api/v1/account/deletion/status`; regenerate the client.
- [x] T3 `apps/api/src/modules/account-deletion/`: `amr` check, acceptance, billing notice, status.
- [x] T4 `apps/api/src/modules/auth/`: refuse an identity with an open request on claim, signup and the
      trusted `app_user_id` path.
- [x] T5 `apps/api/src/modules/commerce/`: Stripe missing customer is done; webhooks per P6; close
      unforwarded receipts.
- [x] T6 `apps/api/src/modules/account-deletion/account-deletion.processor.ts`: steps `identity`,
      `billing`, `content`, `storage`, `account`, with backoff, held state and the two alerts.
- [x] T7 `apps/api/src/workers/`: 15-minute `account-deletion` task, wiring, image contents.
- [x] T8 `apps/web`: Account row, deletion screen, `/account-deletion`, status page, privacy page.
- [x] T9 `apps/mobile`: Account row, deletion screen, final screen, store subscription link.
- [x] T10 Ten locales on both clients, under the parity specs.
- [x] T11 Real-session Playwright journey, Android Maestro flow, iOS flow in the nightly run only.
- [x] T12 Docs: privacy text, deployment guide, runbook, deletion signature, service notes, ledger,
      sprint status, learning path Step 129 with cross-link comments.

**Acceptance Criteria:** criteria 1 to 18 of Story CC-8.17 as written, plus:

- WHEN the process stops after any step's work or before its advance is saved, the next run SHALL
  finish with the same final state and touch no other member's row or object.
- WHEN a table with a text or JSON column is added later, the criterion 8 scan SHALL cover it without
  a change to the test.

## Implementation Notes

- **Phone journeys run nightly on both platforms.** The pull request phone lane runs Expo Go with a
  baked member token, and only a real emailed code can delete an account. The debug Settings legs of
  the nightly live-font jobs already sign in with one, so the journey runs there after the proof
  (`run-story68-native.mjs delete-account`). Those jobs have not run it yet.
- **The final screen follows the member being deleted.** The server ends the session before it
  answers, so both screens hold that member until the answer arrives. A retry reuses the session the
  code opened and the same reference.
- **Sign-in returns to the deletion screen** through one fixed value, `/signin?next=account-deletion`,
  kept in the tab's storage because the Google round trip leaves the page.
- **Local data:** web and mobile remove what they stored for this member, and the guest preview, which
  names nobody. Other members of a shared device keep their drafts. Language and appearance belong to
  the device. A file that cannot be removed is tried again at the next start.
- **A lost answer survives a restart.** The reference, the member and the identity are written down
  before the request leaves, and removed once the receipt is on screen and the device is cleared.
- **Languages of the privacy page:** the whole page is in English only, as it was before this story, so
  its deletion section is too. The deletion screens and the public and status pages speak all ten.

## Plan Change Log

## Review Triage Log

Reviewed at `5faba7b2b` on 2026-12-26 by Codex (16 findings) and a separate security review (5). All
are fixed in this story, each with a test that fails without the fix.

| Finding                                         | Fix                                                                                      | Tests                                |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------ |
| C1 the address could match as a pattern         | Exact match; binding and address checked again under the row lock at acceptance          | INT-40, 41                           |
| C2 completion with a photo still owed           | Storage is checked again on resume and under the garment locks                           | INT-24                               |
| C3, L1 billing work in flight                   | One lock per member around every provider call, the erasure and customer creation        | INT-50 to 52                         |
| C4 staff tokens kept direct database access     | Row policies deny an identity with an accepted deletion                                  | RLS-01                               |
| C5 owned rows that name a second member         | Kept without their owner and without the member's text                                   | INT-11                               |
| C6 the notice could change the account          | The deletion lookup only reads                                                           | INT-42                               |
| C7 Auth outage and stale signed-in screens      | 401 by the unverified subject; both apps check the session after any refused member call | INT-43, WEB-37, 38, NAT-27, 28       |
| C8 captured push registrations                  | Read again before each send and retry                                                    | UNIT-45 to 47                        |
| C9 validation under an exclusive lock           | Bounded swap with `NOT VALID`, then a separate validation                                | DB-07 to 09                          |
| C10 invitation or notice written meanwhile      | The writers share a lock with the acceptance                                             | INT-44, 45, 48                       |
| C11 storage failures looked like waiting        | Counted as failures; each call and each run has a limit                                  | INT-26, 27, UNIT-41                  |
| C12 a restart lost the status link              | The request is written down first and recovered at the next start                        | WEB-33 to 40, NAT-22 to 26, E2E-02   |
| C13 device clean-up took too much or too little | One member's data, share cards included, with a retry                                    | WEB-29, 30, 32, NAT-13, 14, 19 to 23 |
| C14 the hold exception and late deletions       | Named beside every finish date; a passed date reads as overdue                           | I18N-08, WEB-02, 03, 17              |
| C15 signed-in steps and both schemes            | Checked on the real journey and in the native screen tests                               | E2E-01, NAT-02 to 05, 09             |
| C16, M1 the member id in a log                  | Removed; the worker logs the request id                                                  | INT-10                               |
| M2 a slow scan inside short transactions        | The mail search runs before the acceptance; the last transaction has 60 seconds          | INT-25, 46, 47                       |
| L2 alert cooldowns                              | Deleted before the deliveries that name them                                             | INT-10                               |
| L3 Stripe subscription ids                      | A trigger drops them when the member is cleared; the copy names the random id that stays | DB-10, UNIT-42, I18N-08              |

Also checked: Redis keeps no member id past 15 minutes (UNIT-40).

Second look at `48ffb9f92` on 2026-12-26 (Codex, 11 points and what was left of C1). Ten and C1 are
fixed; F9 is accepted.

| Finding                                          | Fix                                                                                                                                              | Tests                          |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ |
| F1 erasure waited for a second connection        | Reads through its own transaction; the lock wait has its own limit; Stripe customers are found by metadata too                                   | INT-53, 54, 57, UNIT-48, 49    |
| F2 a staff token worked again after completion   | The Auth id stays revoked for 24 hours, tied to nothing, and is then dropped                                                                     | RLS-01, INT-32, UNIT-51        |
| F3 a late event named the member by customer     | An event that belongs to no open account keeps no subscription id                                                                                | INT-58, UNIT-42                |
| F4 address and row locked in opposite orders     | The address lock comes first everywhere                                                                                                          | INT-55                         |
| F5 the other member's fields were lost           | Consent mail keeps the other side's fields by name                                                                                               | INT-11                         |
| F6 one unrelated 401 switched the check off      | The same bearer is checked again after 30 seconds                                                                                                | WEB-38, NAT-28                 |
| F7 one record for two deletions                  | One record per reference; nothing is sent when the record cannot be kept                                                                         | WEB-41 to 44, NAT-29, 30, 32   |
| F8 share cards had no owner                      | A private marker names each card's member; the card's own name never does, because it leaves the app; the web key comes from its shared constant | NAT-13, 21, 31, 33, 34, WEB-29 |
| F10 a listing ran past the budget                | It stops between pages and the next run goes on                                                                                                  | INT-27, 28, UNIT-50            |
| F11 a scan that started over after a timeout     | Pages in time order, each committed with its position; the last transaction reads the last minutes only                                          | INT-29                         |
| C1 staff metadata named an account without proof | The row must be bound to the identity, or unbound with its verified address                                                                      | INT-56                         |
| F9 a push between the last read and the send     | Accepted: the read runs right before each send. The runbook names the gap                                                                        | UNIT-45 to 47                  |

Two claims in that report did not hold. No code writes JSON keyed by a member id, so nothing changed
for that case. The web preview key is `couturecast.guest-preview`, as the clean-up had it; `.v1` is in
comments and tests only. CI also found that a federated signup asked for the deleted identity on a
second connection inside its transaction, so five at once emptied the pool (INT-59).

## Design Notes

Before the acceptance transaction, a search lists the queued mail that names the address. Inside it,
in order: address lock, community locks and erasure, the `User` row lock with the proof checked again,
request row, placeholder address with no `auth_user_id`, name and birthdate cleared, invitations to the
address deleted, and the address removed from the listed mail and any written since the search. The
Auth identity is deleted after the commit; a failure there leaves the `identity` step to the worker.

A step that waits (community sweep, late uploads, a hold) is not a failure: it adds no attempt and is
looked at again on the next run. `held` is set only when a held garment is all that is left. The
RESTRICT key from `GarmentItem` to `User` stays as the database's own guard.

## Verification

- `npm exec vitest run src/modules/account-deletion` in `apps/api`: step order, backoff, `amr`.
- `apps/api` integration specs on `scripts/integration-postgres.mjs`: criteria 5 to 13, crash points, scan.
- `packages/db` migration specs: foreign keys, audit immutability, RLS.
- Component specs on web and mobile, locale parity specs, real-session Playwright journey.
- `tsc` in every touched workspace; `node scripts/ci/node-test-gate.mjs native-harness`.
