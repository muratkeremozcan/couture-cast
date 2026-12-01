# Epic 8 context: Deferred backlog burn-down

<!-- Compiled from the deferred-work ledger, story specs and 2026-12-01 triage. Edit freely. -->

Updated: 2026-12-01: created from a read-only sweep of main `053f7d479` and the owner's approval
to run CC-7.23 look ideas on a direct OpenAI provider.

## Goal

Burn down the deferred items that can be built and proven on a laptop and in localhost CI while
preview and production deploys are paused (Vercel Hobby, until 2026-12-30), and finish the Expo
SDK 55 to 58 upgrade one SDK per pull request. Every story closes named ledger or spec lines and
marks them closed at the source when it merges.

## Sources

- `_bmad-output/implementation-artifacts/deferred-work.md` (`L<n>` in `epics.md` is a line there
  at `053f7d479`).
- Story specs: `spec-6-15-expo-sdk58-live-font-scale-layout.md` (Steps 1 to 4),
  `spec-6-17-google-sign-in.md` (email pre-registration), `spec-7-23-ai-written-look-ideas.md`
  (provider and retention), `6-2b-community-screening-release-gate.md` (screening items).
- Coordinator notes outside the repo, cited by CC-8.9: `epic7-coord/HANDOFF-CODEX-COORDINATOR.md`
  and `epic7-coord/MOBILE-NIGHTLY-FOLLOWUP-TEA.md`.

Every item in the stories was re-verified as open against main on 2026-12-01. None of the swept
items had closed since the triage, so none were dropped.

## Stories

| Story    | Title                                      | Closes                                   |
| -------- | ------------------------------------------ | ---------------------------------------- |
| CC-8.1   | Email signup and database identity safety  | 6.17 spec 153-156; CC-0.11 identity TODO |
| CC-8.2   | AI look ideas on a direct OpenAI provider  | Owner approval 2026-12-01; 7.23 provider |
| CC-8.3   | Community backend correctness              | L1424, L1045, L1088; health queue stub   |
| CC-8.4   | Affiliate catalog validation, neutral card | L30, L37 (PRD NFR Integration 2)         |
| CC-8.5   | Premium state resilience                   | L295, L303, L124, L118, L224             |
| CC-8.6   | Test data hygiene                          | L931, L1108, L315                        |
| CC-8.7   | Contract and integration test reliability  | L95, L584, L400, L154, L146, L238        |
| CC-6.15b | Expo SDK 55 upgrade                        | 6.15 spec Step 1                         |
| CC-6.15c | Expo SDK 56 upgrade                        | 6.15 spec Step 2                         |
| CC-6.15d | Expo SDK 57 upgrade                        | 6.15 spec Step 3                         |
| CC-6.15e | Expo SDK 58 and live font-scale fix        | 6.15 spec Step 4                         |
| CC-8.8   | CI coverage gaps                           | L1482, L1399, L1184, L160, L249          |
| CC-8.9   | Native nightly reds                        | 6.15 spec 432; L1480; coordinator notes  |
| CC-8.10  | Community worker image re-baseline         | L1497, L1415, L1427                      |
| CC-8.11  | Image screening classifier and safe corpus | L1407, L1412                             |
| CC-8.12  | Fresh sealed caption holdout               | L1410, L1489                             |
| CC-8.13  | Quantized FashionCLIP                      | L1494                                    |
| CC-8.14  | Docs and status consistency                | L794, L763, L453                         |

## Sequencing

1. CC-8.1 first: it closes an unauthenticated write that lets someone claim another person's
   email, and the database identity fallback that would resolve to that row.
2. CC-8.2 second: the owner approved it on 2026-12-01, and it is ready to enable once deploys
   resume.
3. CC-8.3 to CC-8.7 next: backend, commerce, premium and test reliability work with no native
   upgrade dependency. CC-8.5 adds `expo-linear-gradient` through `expo install`, so it lands
   before the SDK steps move it.
4. CC-6.15b to CC-6.15e in SDK order. Step 2 opens only after iOS builds move to Xcode 26.4 or
   later (spec-6-15 line 66).
5. CC-8.8 after CC-6.15e, because its blocking vulnerability scan needs the Expo majors moved.
   CC-8.9 after CC-6.15e, because SDK 58 carries the live font-scale fix its iOS legs depend on.
6. CC-8.10 before CC-8.11 and CC-8.12: one deliberate worker image re-baseline, then the
   classifier and caption holdout measure against it.
7. CC-8.13 and CC-8.14 last; neither blocks anything.

## Decisions

1. **OpenAI retention (CC-8.2).** CC-7.23 required request-level zero data retention through the
   Vercel AI Gateway. The owner approved a direct OpenAI provider on 2026-12-01. Every request
   sets `store: false`; the story spec records OpenAI's documented API retention next to the
   original requirement so the difference is explicit. The key lives in the root env files and a
   GitHub Actions secret; CI and tests never call the real API.
2. **Low-value tail included.** The Winter Metallic gradient and the `premium:update` socket push
   ship in CC-8.5. Nothing in the ledger sweep is deferred again.
3. **One story per SDK step.** CC-6.15b covered four SDK upgrades, which broke the one PR per
   story rule; it is now four stories.

## Out of scope

Listed in full under Epic 8 in `epics.md`: anything that needs a live deploy, an app store, a
vendor, legal review or an owner decision, including production enablement of CC-8.2, the
CC-6.15 D7 and D11 gates, hosted worker operations and the screening `canary-hosted` gate. The
UX specification refresh for the five-tab shell (UX-07) needs the UX designer in its own session.

## Guardrails

- Isolated `DATABASE_URL` and `INTEGRATION_TEST_DATABASE_URL` with
  `PLAYWRIGHT_SKIP_DB_RESET=true` for every database, API integration and Playwright run.
- No macOS jobs on pull requests; native iOS evidence is a recorded local run on the head SHA.
- Jobs that deploy to or test against Vercel are expected red until deploys resume and do not
  block a story.
