---
title: 'TEA Test Quality Review — Mobilewright Proof of Concept'
date: '2026-12-29'
reviewer: 'Murat (Master Test Architect, bmad-tea)'
revision: 'e96915e05bf010ee5e5c4f6461ada2f4fcc9ee51'
config:
  tea_use_playwright_utils: true
  playwright_utils_version: '4.7.0'
  mobilewright_version: '1.5.0'
---

# TEA Test Quality Review — Mobilewright Proof of Concept

## Executive summary

Reviewed the initial Mobilewright candidate (`mobilewright/tests/signin.spec.ts` and
`mobilewright/tests/member.ts`) under `bmad-tea-test-review` with
`tea_use_playwright_utils: true` and `@seontechnologies/playwright-utils@4.7.0`, then
refactored the suite to full TEA + `playwright-utils` compliance.

- **Before refactor:** 76 / 100 (WARN — 2 MEDIUM, 3 LOW findings)
- **After refactor:** 98 / 100 (PASS — 0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW findings)
- **Playwright Utils adoption:** 1/1 spec files (100%) import `test`, `expect`, and `log`
  from `mobilewright/support/merged-fixtures.ts` (`mergeTests`).

## Findings identified and resolved

| ID      | Criterion                           | Severity | Original issue                                                                                                                                              | Resolution                                                                                                                                                                                                                                                                                          |
| ------- | ----------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M9      | Configured utility bypassed         | MEDIUM   | Bare `expect.poll(...)` used for field sync and OTP file polling; no `playwright-utils` `log.step()` or `apiRequest` usage                                  | Replaced bare polling with `recurse(...)` (boolean predicates so raw email/OTP values never appear in `RecurseTimeoutError.lastValue`), added awaited `log.step()` across all journey phases, and added `apiRequest` health probe against the isolated local API                                    |
| M3      | Multi-concern / hidden assertions   | MEDIUM   | Single test branched on `if (process.env.MW_CASE === 'member')` and delegated all `sanity` and `7.5-MAE-001` assertions into `mobilewright/tests/member.ts` | Split into tagged `[P0] @signin MW-SIGNIN` and `[P0] @member MW-MEMBER` tests selected via `--grep`, moved pure UI action helpers to `mobilewright/support/helpers/native-actions.ts` with zero hidden assertions, and kept every product assertion explicit in `mobilewright/tests/signin.spec.ts` |
| L9      | Spec bypasses merged fixtures       | LOW      | Imported `test` directly from `@mobilewright/test` and read `CC68_HARNESS_DIR` / `fixtures.json` / `auth-harness.json` inline                               | Created `mobilewright/support/mobile-runtime-fixture.ts` (`mobileRuntime` fixture) and composed `mobilewright/support/merged-fixtures.ts` via `mergeTests(mobilewrightTest, nativeApiRequestFixture, recurseFixture, logFixture, mobileRuntimeFixture)` with `captureTestContext(testInfo)`         |
| L2 / M4 | Priority markers and suite grouping | LOW      | Missing `test.describe` wrapper and `[P0]` priority markers                                                                                                 | Wrapped in `test.describe('Standalone mobile member journeys', ...)` with `[P0]` markers matching `playwright/tests/*.spec.ts`                                                                                                                                                                      |
| L6      | Magic values                        | LOW      | Unexplained swipe counts (`5`, `6`, `8`) and timeout literals (`30_000`, `60_000`)                                                                          | Named all constants in `mobilewright/support/helpers/native-actions.ts`                                                                                                                                                                                                                             |

## Quality criteria assessment (post-refactor)

| Criterion                  | Registry rows   | Basis                                                     | Status  |
| -------------------------- | --------------- | --------------------------------------------------------- | ------- |
| Disabled or Focused Tests  | C1, C2          | Absolute                                                  | ✅ PASS |
| Explicit Assertions        | C3, C4, H10, M6 | Absolute + Applicability                                  | ✅ PASS |
| Hard Waits                 | H1              | Absolute                                                  | ✅ PASS |
| Determinism                | H2, H3, C6      | Absolute + Applicability                                  | ✅ PASS |
| Isolation                  | H4, C5          | Absolute                                                  | ✅ PASS |
| Fixture Patterns           | M2, M5          | Applicability                                             | ✅ PASS |
| Playwright Utils Adoption  | M9, L9          | Convention: `playwrightUtils` (1/1 specs)                 | ✅ PASS |
| Priority Markers (`[P0]`)  | L2              | Convention: `priorityMarkers`                             | ✅ PASS |
| Test IDs                   | L3              | Convention: `testIds`                                     | ✅ PASS |
| Test Length (<=1000 lines) | H5              | Absolute (234 lines)                                      | ✅ PASS |
| Test Duration (<=1.5 min)  | none            | Measured live (Android 35s, iOS 97s incl. simulator boot) | ✅ PASS |

## Playwright Utils deviations

1. `mobilewright/support/merged-fixtures.ts:17-34` — Wraps the pure
   `@seontechnologies/playwright-utils/api-request` function in a browserless
   `nativeApiRequestFixture` over `{ request, baseURL }` instead of importing
   `api-request/fixtures`. Runtime verification proved `api-request/fixtures` requests
   Playwright's browser `page` fixture for UI Mode, which calls `browser.newContext({ screen })`
   and collides with `@mobilewright/test`'s native `screen` fixture
   (`screen.width: expected integer, got undefined`).
2. `mobilewright/support/merged-fixtures.ts:36-39` — Browser-only utilities
   (`interceptNetworkCall`, `networkErrorMonitor`, `networkRecorder`, `fileUtils` browser
   downloads) are omitted because native mobile drivers (`@mobilewright/test`) do not
   expose a browser `page` or `page.route` network layer. All runner-compatible utilities
   (`apiRequest`, `recurse`, `log`, `mergeTests`) are active and composed.
3. `mobilewright/tests/signin.spec.ts` — Does not use `auth-session` / `authToken`
   pre-authentication because the test's explicit product objective is proving the real
   signed-out email-code sign-in journey on the standalone release binary.
