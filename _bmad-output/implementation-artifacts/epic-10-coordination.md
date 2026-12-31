# Epic 10 coordination log

Updated: 2026-12-29: started.

This is the resume point for the Mobilewright migration. Read it after the
[plan](../planning-artifacts/mobilewright-migration-plan.md). The coordinator updates it at each merge.

## State

| Work                                      | Branch                              | PR            | State      | Evidence                                                            |
| ----------------------------------------- | ----------------------------------- | ------------- | ---------- | ------------------------------------------------------------------- |
| Pilot                                     | `test/mobilewright-android-poc`     | 390           | merged     | [decision](../test-artifacts/mobilewright/decision.md)              |
| Maestro out of automatic CI, and the plan | `docs/mobilewright-migration-plan`  | 391           | merged     | Guard `scripts/ci/maestro-dispatch-only.mjs`                        |
| CC-10.2 app built once                    | `ci/mobilewright-app-once`          | 392           | merged     | Ten reused builds at 144 s p95 against 360 s                        |
| CC-10.1 test kit                          | `test/mobilewright-kit`             | 393           | merged     | 10 of 10 CI runs on fresh emulators                                 |
| CC-10.3 sign-in and guests                | `test/mobilewright-auth`            | 394           | merged     | Preview e2e reads its Supabase keys from Vercel                     |
| CC-10.4 device services                   | `test/mobilewright-device-services` | 395           | merged     | Location spec 10 of 10, run 52942561513                             |
| CC-10.5 iOS in CI                         | `ci/mobilewright-ios`               | 396, 399, 402 | proof open | Specs pass; a launch timeout in the fill run is being traced        |
| CC-10.8 sharded lane                      | `ci/mobilewright-lane`              | 397           | merged     | p95 of the slowest shard needs ten nightly runs                     |
| CC-10.6 debug app and share card          | `test/mobilewright-native-proof`    | 398           | merged     | Share card 11 of 11 on 11 emulators                                 |
| CC-10.7 small phone pictures              | `test/mobilewright-visual`          | 400           | merged     | Pictures 12 of 12 on 12 emulators                                   |
| Hosted flakes                             | `fix/mobilewright-*`                | 401, 403      | merged     | Each cause reproduced, no test retries                              |
| CC-10.15 pull request gate                | `ci/mobilewright-pr-gate`           | 404           | merged     | Planted sign-in and saving bugs (405, 406) each turned the gate red |
| CC-10.9 navigation, Today, localization   | `test/mobilewright-navigation`      | 408           | merged     | Hosted 10x run 53008960971                                          |

An earlier round of CC-10.1 passed 9 of 10. The seed drew a random community group until it got the
right one, and one member in 4,096 never did. The seed now chooses the group before signup.

One lockfile pull request beside seven others takes the cache to 7.15 GB, 0.15 GB over. The three
Robolectric entries and the two Ubuntu package sets could shrink.

## Standing decisions

- Murat, 2026-12-29: Maestro CI jobs are off during the migration and probably after it. The files stay.
- The three owner decisions in section 12 of the plan use their defaults until Murat says otherwise.
- The coordinator may merge when only the Vercel jobs and the gate they turn red are failing and no
  comment is open. The Vercel account is paused. Any other red check blocks the merge.

- Murat, 2026-12-29: every new or changed test file is written with `bmad-tea-automate` and passes
  `bmad-tea-test-review` before a commit or push. A Codex peer runs that review. TEA 5.0.0 holds the
  Mobilewright knowledge. Use playwright-utils throughout. CC-10.8 adds burn-in to CI.
- The Mac runs two Android emulators at most.

## Open questions

None.
