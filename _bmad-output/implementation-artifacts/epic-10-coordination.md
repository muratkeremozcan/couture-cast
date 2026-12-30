# Epic 10 coordination log

Updated: 2026-12-29: started.

This is the resume point for the Mobilewright migration. Read it after the
[plan](../planning-artifacts/mobilewright-migration-plan.md). The coordinator updates it at each merge.

## State

| Work                                      | Branch                             | PR  | State  | Evidence                                                       |
| ----------------------------------------- | ---------------------------------- | --- | ------ | -------------------------------------------------------------- |
| Pilot                                     | `test/mobilewright-android-poc`    | 390 | merged | [decision](../test-artifacts/mobilewright/decision.md)         |
| Maestro out of automatic CI, and the plan | `docs/mobilewright-migration-plan` | 391 | merged | Guard `scripts/ci/maestro-dispatch-only.mjs`                   |
| CC-10.2 app built once                    | `ci/mobilewright-app-once`         | 392 | in CI  | Cold run 52665541146 passed: app 10.5 min, saved shell 18.9 MB |
| CC-10.1 test kit                          | `test/mobilewright-kit`            | 393 | in CI  | Local burn-in 60 of 60 on two wiped emulators                  |

Next: merge 392, then CC-10.1, then start wave 1a: CC-10.3, CC-10.4 and CC-10.5, one worktree each.

Resume here (2026-12-30): both pull requests wait for CI. Only the Vercel checks and `gate` may be red.
CC-10.2 has its evidence: ten reused builds at 144 s p95 against 360 s. The from-scratch run
52668914408 was still running its last job. CC-10.1 still needs ten green `mobilewright.yml` runs on its branch;
start nine more once run 52670784420 has saved the shell. Read the CodeRabbit review of both.
Each story brief names its worktree, one device, the reserved learning-path step and the rules in this
file. Two cache entries could shrink: the three Robolectric entries and the two Ubuntu package sets. One
lockfile pull request beside seven others takes the cache to 7.15 GB, 0.15 GB over.

2 of 41 root flows are on Mobilewright: `sanity` and `garment-detail-tag-edit-flow`.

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
