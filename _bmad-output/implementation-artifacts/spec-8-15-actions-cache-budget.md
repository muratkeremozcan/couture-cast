---
title: 'Story CC-8.15: GitHub Actions cache budget'
type: chore
ticket: '8-15-actions-cache-budget'
created: '2026-12-02'
status: in-review
baseline_revision: '04158f54efe4325c215582d6ec55fc5d975da965'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran:
  - 'quick'
  - 'agy-full-review'
review_loop_iteration: 0
context:
  - '_bmad-output/planning-artifacts/epics.md'
  - '/Users/murat/opensource/cc/backlog-coord/815-carry.md'
  - '/Users/murat/opensource/cc/backlog-coord/8.15-test-plan.md'
---

<frozen-after-approval>

## Intent

**Problem:** The Actions cache sits above GitHub's 10 GB cap, so LRU eviction removes main's
entries and new pull requests miss the weekly Ubuntu WebKit package cache; one run then spent its
whole 600 s apt bound and ran no test (commit `9a12fced8`). On 2026-12-02 16:49 UTC main alone
held 39 entries and 12.88 GB with no pull request open (Gradle 6.3 GB in seven deduplicated
entries, Supabase images 2.4 GB in two exclude variants, AVD 1.6 GB). Pull requests also save
branch-independent caches of their own, and nothing removes a closed pull request's entries at
once.

**Approach:** One policy module lists every cache key as main-only or PR-saved. Main-only keys
are restored everywhere and saved only on main (main pushes plus a Monday refresh workflow);
a `node --test` spec enforces it. Main shrinks: one Gradle writer, one Supabase image set, no
npm download cache. A closed pull request's entries are deleted at once. The apt install gets a
bounded fallback-mirror retry. The story also carries the PR 347 leftovers
(`backlog-coord/815-carry.md`): five CodeRabbit threads (one privacy fix), unwrapped Gradle calls,
and the native dispatch follow-ups.

## Boundaries & Constraints

**Always:**

- Main-only keys: restore with `actions/cache/restore`, save with `actions/cache/save` whose `if:`
  ANDs `github.ref == 'refs/heads/main'`. Never the combined `actions/cache` for them.
- Every `setup-gradle` step sets `cache-read-only` explicitly.
- Budget (AC5): main total + 7 x this PR's per-PR total <= 7 GB, measured from
  `gh api repos/muratkeremozcan/couture-cast/actions/caches`, recorded per ref with date and command.
- Private Maestro output is deleted on every exit path of the flow runner.
- Workflow and CI file edits: run every spec that reads the changed files.

**Never:**

- No Vercel, preview or production change. No macOS job on pull requests.
- No `pull_request_target`. The cleanup checks out the default branch only.
- Do not loosen PS-2's read count.
- The Home style chip wrap and the SDK 55 Home baseline belong to CC-6.15e (coordinator
  decision 2026-12-02); CC-8.10 AC4 belongs to CC-8.12.

## I/O & Edge-Case Matrix

| Scenario              | Input / State                            | Expected Output / Behavior                                          | Error Handling                                      |
| --------------------- | ---------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------- |
| PR run, main-only key | PR ref, main entry exists                | restores main's entry, saves nothing                                | miss: job continues cold                            |
| Main push, miss       | `refs/heads/main`                        | saves the entry                                                     | lost save race does not fail the job                |
| Monday refresh        | cron Monday 00:37 UTC                    | saves this ISO week's Ubuntu key, Playwright browsers, Supabase set | job fails red, so the miss is visible               |
| PR closes or merges   | `pull_request` closed, PR n              | deletes every `refs/pull/n/merge` entry, logs count and bytes       | 404 counts as gone; 403 fails with `::error::`      |
| Slow apt mirror       | cache miss, mirror at 10 MB/min          | attempt bound, then one fallback-mirror attempt, all inside 300 s   | `::error::` names mirror, bytes fetched, missed key |
| New unguarded save    | workflow adds PR save of a main-only key | policy spec fails                                                   | names workflow, job, step                           |
| Trace write throws    | private flow failed, ENOSPC              | tmp output deleted, Maestro failure surfaces                        | trace error logged, not thrown                      |

</frozen-after-approval>

## Code Map

- `.github/actions/setup-playwright-browsers/action.yml` -- combined `actions/cache` for `playwright-` (line 14) and every-ref Ubuntu save (51); `timeout 600` around apt (46).
- `.github/actions/node-dependencies/action.yml` -- `node-modules-v1` exact key, saves on any Linux ref (87, PR-saved by design, AC3); `setup-node` `cache: npm` on miss (50).
- `.github/actions/start-local-supabase/action.yml` -- key step (114), restore (146), save (650), default exclude (54).
- `scripts/ci/supabase-image-cache.mjs` -- key includes the exclude hash; two variants exist because `pr-mobile-e2e.yml:244` passes an exclude without mailpit.
- `scripts/ci/ubuntu-package-cache.mjs` -- ISO-week key, reuse unchanged.
- `scripts/ci/apt-install.sh` -- retry loop, no bound of its own; `apt-install.test.mjs` stubs sudo/npx/sleep (macOS Bash 3.2).
- `scripts/ci/prune-actions-cache.mjs` + `.github/workflows/actions-cache-prune.yml` -- already runs on `pull_request: closed`; pure `cachesToPrune`. Extend, do not add a second cleanup.
- Gradle: `setup-gradle` in android-native (6 jobs), pr-accessibility-focus (3), story65 (1), pr-share-card-native (2), pr-modal-system-bars, pr-share-native-unit, pr-task-manager-migration, pr-text-layout-probe. Restore precedence falls back to the most recent entry on the same OS, so read-only jobs restore the single writer's entry.
- Other every-ref saves: `pr-checks.yml:797` fashion-clip, `pr-apple-native.yml:92` swift-linux, robolectric caches in pr-share-native-unit (100), pr-task-manager-migration (75), pr-text-layout-probe (71), `pr-mobile-e2e.yml:354` AVD, `pr-share-card-native.yml:795` Ubuntu packages, `contract-testing.yml:151` openapi jar (runs only off push today).
- Unwrapped Gradle: `pr-text-layout-probe.yml:84`, `pr-share-native-unit.yml:109`, `pr-task-manager-migration.yml:87`, `pr-share-card-native.yml:266,526`, `scripts/ci/accessibility-focus-device-tests.sh`; wrapper `scripts/ci/gradle-resolution-retry.mjs`.
- CodeRabbit: `maestro/subflows/open-app.yaml:29-37,349-357`; `maestro/subflows/close-expo-go-sheet.yaml:101-126`; `scripts/run-story65-native.mjs:718-766`; `scripts/lib/maestro-closed-trace.mjs`; `playwright/tests/settings-sections-real-session.spec.ts:291-300`; `scripts/lib/expo-go-link-endpoint.mjs:100-104,181-219`.

## Tasks & Acceptance

**Execution:**

- [x] `scripts/ci/cache-policy.mjs` -- new: `MAIN_ONLY` and `PR_SAVED` prefix lists, each with reason and producing script; the inventory table below is generated from the same facts -- AC1, AC7 single source.
- [x] `.github/actions/setup-playwright-browsers/action.yml` -- split browser cache into restore + main-guarded save; guard the Ubuntu save to main; wrap apt with the new budget and pass `APT_INSTALL_CACHE_KEY` -- AC2, AC6.
- [x] `scripts/ci/apt-install.sh` -- `APT_INSTALL_BUDGET_SECONDS` (default 300, validated), per-attempt bound with `timeout -s TERM` when present, one attempt against `APT_INSTALL_FALLBACK_MIRROR` (default `http://archive.ubuntu.com/ubuntu`), `::error::` with mirror host, bytes fetched and cache key; outer step `timeout` 330 as backstop -- AC6.
- [x] `scripts/ci/supabase-image-cache.mjs` + `start-local-supabase/action.yml` -- key from one canonical image set (default exclude without mailpit); save only on main and only when the job started every canonical image -- main trim, AC2.
- [x] `node-dependencies/action.yml` -- drop `cache: npm` (node_modules cache covers hits) -- trim PR saves.
- [x] Gradle workflows -- android-native `release-builds` is the one writer (`cache-read-only: github.ref != 'refs/heads/main'`); every other `setup-gradle` step `cache-read-only: true`; robolectric/fashion-clip/swift/AVD/share-card Ubuntu/openapi caches become restore + main-guarded save -- AC2, AC7, main trim.
- [x] Gradle call sites listed in Code Map -- route through `gradle-resolution-retry.mjs`; add it, `transient-resolution-retry.cjs` and `scripts/ci/gradle/**` to their path filters -- carry 4.
- [x] `.github/workflows/actions-cache-refresh.yml` -- new: cron `37 0 * * 1` + dispatch, on main: node deps, setup-playwright-browsers, start-local-supabase (canonical set), stop -- AC2.
- [x] `scripts/ci/prune-actions-cache.mjs` + `actions-cache-prune.yml` -- closed-PR mode for `refs/pull/<n>/merge`, count and bytes logged, 404 as gone, injectable client; main untouched -- AC4.
- [x] `scripts/lib/maestro-closed-trace.mjs` + `scripts/run-story65-native.mjs` -- exported helper runs the flow and trace write in try, deletes private output in finally; trace error logged -- CodeRabbit r4769483540 (privacy).
- [x] `maestro/subflows/open-app.yaml` -- reset `expoGoSheetClosed` as first `retry.commands` entry -- r4769483529.
- [x] `maestro/subflows/close-expo-go-sheet.yaml` -- keep the Android sheet wait after the Tools branch (onboarding sheet not proven consumed); record decision in Design Notes -- r4771618803.
- [ ] `playwright/tests/settings-sections-real-session.spec.ts` -- TEA: observe first-page waits with goto in one `Promise.all` -- r4771618823.
- [x] `scripts/lib/expo-go-link-endpoint.mjs` -- try/catch around the handler; 400 on body read failure, destroy if headers sent -- r4771618838.
- [ ] Native follow-ups (carry 2, 3, 6, 7) -- read ios-native 46929113975 and android-native 46929123829 on main; fix every red in this PR (TEA owns test-side reds); set expo-dev-menu Tools button off in native debug builds if its plugin option exists in the installed version; add a light status bar assertion in the dev client live font lane if none exists.
- [x] `_bmad-output/project-knowledge/learning-path-step-by-step.md` -- Step 118; Step 117 to merged; cross-link comments in the policy spec and changed workflows -- AC8.
- [ ] `sprint-status.yaml` -- in-progress now, done before the final push; close carry items in `815-carry.md` with the PR number.

**Acceptance Criteria:**

- Given the epics.md CC-8.15 AC1-AC8, when the PR merges, then each holds with its evidence below.
- Given the policy spec, when a workflow adds an unguarded save of a main-only key, then `node --test` fails naming workflow, job and step.

## Design Notes

- Review round 1 (agy, `backlog-coord/8.15-review.md`), decided 2026-12-02:
  - Gradle 8.14.3 (H2): the standalone Robolectric unit-test projects of pr-share-native-unit,
    pr-task-manager-migration and pr-text-layout-probe get their own main writer, the Monday
    refresh's `robolectric-gradle` job, with transforms excluded. setup-gradle v4 reads
    `GRADLE_BUILD_ACTION_CACHE_KEY_JOB` and `_JOB_INSTANCE` (sources/src/caching/cache-key.ts), so
    the writer and the three jobs share the key `gradle-home-v1|Linux-X64|robolectric-unit-tests
[gradle-8.14.3]` and each restores the writer's entry first. Modal system bars and the
    accessibility focus Robolectric job build inside the generated app project on its Gradle 9.0.0
    wrapper, so the release writer serves them. `GRADLE_WRITERS` in `scripts/ci/cache-families.mjs`
    lists both writers.
  - Prune (H2): non-writer `gradle-home-v1` entries on main go only once main holds the release
    writer's home entry, and the 48 h idle prune keeps the newest main entry of every group of a
    MAIN_ONLY family (`cacheGroup`: the key up to its first content hash, ISO week dropped).
    `scripts/ci/cache-families.mjs` holds the lists with no dependency, so the prune workflow,
    which installs nothing, reads them.
  - `cc68-native-android-` (M3) is MAIN_ONLY: only pr-share-card-native's device lanes save it,
    and they never run on a pull request. Its saves now AND the main guard; the share-sheet
    journey reads the share-receive scan step, so a dispatch off main still runs it.
  - `continue-on-error` on main saves (M4, coordinator decision): every main-only
    `actions/cache/save` step sets `continue-on-error: true`, so a cache service error on main
    cannot fail a green job. actions/cache v4's `saveImpl` already catches its errors and warns;
    the flag also covers anything the action may change later. The rule that kept it off the
    Swift and browser-acceptance saves (`share-card-lanes.mjs` "steps cannot hide failures",
    `apple-native-workflow.test.mjs`) protects a required lane from hiding a failed check; a cache
    save checks nothing, so `share-card-lanes.mjs` now allows continue-on-error on
    `actions/cache/save` steps only.
  - apt (H3): the budget and fallback apply only when the caller sets
    `APT_INSTALL_BUDGET_SECONDS` (setup-playwright-browsers sets 300); pr-checks and
    share-card-browser-deps keep their retries under their step timeouts. The default fallback is
    a mirror list of archive.ubuntu.com then mirrors.edge.kernel.org, which apt's mirror method
    fails over between, since share-card-browser-deps recorded archive.ubuntu.com itself timing
    out. `mirror+file:` sources (the hosted 24.04 image) are named by their first listed host and
    rewritten in both forms; held bytes read through `sudo -n`; `DPkg::Lock::Timeout` is a tenth
    of the budget, and the dpkg repair retries for that long.
  - `setup-go-` and `node-cache-` caches are dropped from the macOS nightly jobs: GoTrue builds
    only when its pinned native-supabase build misses, and the npm download cache served two
    nightly jobs. Both took room from the budget (Measurements). The policy now reads setup-go's
    default (`cache` on) as a save.
- Carry 6 (decided 2026-12-02): the development client starts with its floating Tools button
  off, through the expo-dev-client config plugin option `toolsButton: false` in
  `apps/mobile/app.json` (expo-dev-launcher 55 writes `EXDevMenuShowFloatingActionButton=false`
  to the Android manifest and the iOS Info.plist; `npx expo config --type introspect` shows both).
  android-native 46929123829: the debug Test Store legs failed in `close-expo-go-sheet.yaml`'s
  Tools branch, whose fallback tap on "Tools" opens nothing on API 36. Only the debug source set
  of expo-dev-menu reads the flag, so release builds are unchanged; developers keep the menu
  through shake and Metro's `m` key. The native build cache key changes with it
  (`cc68-native-android-v1-64043bdf...` to `...-fa577539...` locally), so no cached client with
  the button is reused.
- Carry 3 (2026-12-02): the Test Store driver passes `APP_URL` (the development client URL its
  launch opens, or `couturecast://` for minifiedDebuggable), so the `open-settings.yaml` retry
  through `relaunch-app.yaml` reopens the app instead of an empty VIEW intent. The
  minifiedDebuggable legs showed the launcher after `am start` on every SDK 55 run; no uploaded
  log names the cause, so a failed Android flow now keeps a redacted, capped logcat crash excerpt
  (`crashExcerpt` in `scripts/lib/test-store-journey.mjs`: AndroidRuntime, ActivityManager ANR,
  crash and died lines for the app, native fatal signals, `pidof`). The next dispatch names the
  crash.
- Decided 2026-12-02 by the projection under Measurements: Gradle's artifact transforms leave the
  writer's cache (`gradle-home-cache-excludes: caches/transforms-4, caches/*/transforms`, the two
  patterns of setup-gradle v4's own transforms entry; v4 deletes excluded paths in `beforeSave`
  before it extracts entries, and run 46929123829 shows the app builds on Gradle 9.0.0 under
  `caches/9.0.0/transforms`). The pr-mobile-e2e AVD snapshot cache is dropped: all 11 shards
  (9 member, signed-out, visual) create and cold-boot the AVD. Cost from PR 347 run 46920024684:
  the visual shard, already cold, reached "Emulator booted" 53 s after its step started; cached
  shards took an 18 s restore plus 18 s, so about 17 s more per member and signed-out shard.
  That run's slowest shard took 18.3 minutes (shard 9), so about 18.6 against the 20 minute
  ceiling. A cold system's first-minute warm-up could add more; CI on the PR measures it.
- Main trim order, by measured size: Gradle (6.3 GB to about 2.2 with one writer), Supabase images
  (2.4 to 1.2), npm cache (PR only). If the AC5 measurement still exceeds 7 GB, the next lever is
  the AVD snapshot (1.6 GB, one PR job boots cold). Decided by measurement, recorded below.
- One Gradle writer, not one per workflow: the robolectric jobs download their few extra
  artifacts through the mirror retry; their `robolectric-*` jar caches stay (main-only).
- close-expo-go-sheet: CodeRabbit asked to set `expoGoSheetClosed` after the Tools branch. The
  15 s wait guards the onboarding sheet, and opening the menu by key is not proven to consume
  onboarding. Safest choice: keep the wait (cost is time, not failures); reply on the thread.
- `cc68-native-ios-` main guard (TEA question): `ios-native-jobs.yml` runs only from
  `ios-native.yml` (schedule on main, dispatch) and `ios-native-canary.yml` (schedule). A
  schedule always runs on main, so the guarded save and its "Require the saved development client"
  lookup still run, and the shards' fail-on-cache-miss restore finds the entry. A dispatch of any
  ref already saved nothing and hands the client over as an artifact. The guard changes no run
  today; it stays main-only.
- Supabase: the key always names `CANONICAL_EXCLUDE` (the default list with Mailpit started), so
  the existing main entry with that exclude hash is reused. A start with the default list restores
  the same set and loads a superset; only a start of every canonical image may save
  (`canonical=true` output), and only on main.
- `node-modules-v1` stays PR-saved (AC3): a lockfile-changing PR saves one 0.63 GB entry, freed
  at close by AC4.

## Inventory (AC1)

Generated by `node scripts/ci/cache-policy.mjs inventory
backlog-coord/8.15-evidence/caches-20261202T1649Z.tsv --summary` from the policy lists
(`scripts/ci/cache-families.mjs`) and the 2026-12-02 16:49 UTC listing; sizes are before this
story's trim. The same command without `--summary` names every restoring job. Restorers follow
composite actions to the jobs that use them, and a Linux-only composite step (node-dependencies)
counts only Linux jobs.

| Key prefix               | Class        | Measured size by ref    | Saved by               | Restored by             |
| ------------------------ | ------------ | ----------------------- | ---------------------- | ----------------------- |
| `playwright-`            | main-only    | refs/heads/main 0.39 GB | `refs/heads/main` only | 7 jobs in 4 workflows   |
| `ubuntu-packages-v1-`    | main-only    | refs/heads/main 0.14 GB | `refs/heads/main` only | 9 jobs in 5 workflows   |
| `supabase-images-v2-`    | main-only    | refs/heads/main 2.53 GB | `refs/heads/main` only | 21 jobs in 9 workflows  |
| `gradle-`                | main-only    | refs/heads/main 6.60 GB | `refs/heads/main` only | 21 jobs in 9 workflows  |
| `robolectric-`           | main-only    | refs/heads/main 0.25 GB | `refs/heads/main` only | 4 jobs in 4 workflows   |
| `fashion-clip-`          | main-only    | refs/heads/main 0.39 GB | `refs/heads/main` only | 1 jobs in 1 workflows   |
| `swift-linux-`           | main-only    | refs/heads/main 0.16 GB | `refs/heads/main` only | 1 jobs in 1 workflows   |
| `openapi-generator-jar-` | main-only    | none listed             | `refs/heads/main` only | 2 jobs in 2 workflows   |
| `cc68-native-ios-`       | main-only    | none listed             | `refs/heads/main` only | 3 jobs in 1 workflows   |
| `native-supabase-`       | main-only    | none listed             | `refs/heads/main` only | 6 jobs in 1 workflows   |
| `cc68-native-android-`   | main-only    | refs/heads/main 0.05 GB | `refs/heads/main` only | 6 jobs in 1 workflows   |
| `node-modules-v1-`       | PR-saved     | refs/heads/main 0.66 GB | any ref on a miss      | 51 jobs in 16 workflows |
| `psp-`                   | action-saved | refs/heads/main 0.00 GB | the action, any ref    | 5 jobs in 3 workflows   |

Not cached at all since this story: `avd-` (pr-mobile-e2e, 1.72 GB on 2026-12-02 16:49),
`gradle-transforms-v1-` (excluded from both Gradle writers), `setup-go-` (GoTrue's Go caches)
and `node-cache-` (npm's download cache on the macOS nightly jobs).

## Measurements (AC5)

- 2026-12-02 16:49 UTC, `gh api 'repos/muratkeremozcan/couture-cast/actions/caches?per_page=100'`:
  `refs/heads/main` 39 entries, 12.88 GB; no PR entries. Evidence:
  `backlog-coord/8.15-evidence/caches-20261202T1649Z.tsv`.
- 2026-12-02 17:29 UTC, `gh api --paginate 'repos/muratkeremozcan/couture-cast/actions/caches?per_page=100'
--jq '.actions_caches[] | [.id, .ref, .key, .size_in_bytes, .created_at, .last_accessed_at] |
@tsv'`: `refs/heads/main` 46 entries, 11.22 GB; no PR entries. LRU had already evicted the
  playwright, fashion-clip, swift-linux, robolectric and cc68-native-android entries of 16:49.
  Evidence: `backlog-coord/8.15-evidence/caches-20261202T1729Z.tsv`.

- 2026-12-02 18:12 UTC, the same command: `refs/heads/main` 42 entries, 13.16 GB, written by the
  android-native dispatch 46929123829 under the old Gradle policy (five `gradle-dependencies-v1`
  and seven `gradle-transforms-v1` entries). Evidence:
  `backlog-coord/8.15-evidence/caches-20261202T1812Z.tsv`.

### Projection of main under the new policy (2026-12-02, from the three listings above)

One kept main entry per family under this branch's rules. A measured size is the largest entry of
that family in any of the three listings; an estimate is marked and says what it is based on.

| Family                                       | Kept on main                                | Size (GB) | Source                                                         |
| -------------------------------------------- | ------------------------------------------- | --------- | -------------------------------------------------------------- |
| `playwright-`                                | one, lockfile key                           | 0.387     | 16:49                                                          |
| `ubuntu-packages-v1-` WebKit                 | one, this ISO week                          | 0.138     | all three                                                      |
| `ubuntu-packages-v1-` browser-acceptance     | one, this ISO week                          | 0.20      | estimate: WebKit set plus Chromium and Firefox packages        |
| `supabase-images-v2-`                        | one, canonical (`exclude5b9b074f30a3cc30`)  | 1.271     | 17:29                                                          |
| `gradle-` release writer                     | dependencies, wrapper, generated jars, home | 1.474     | 18:12 (largest dependencies entry, 1.286)                      |
| `gradle-` Robolectric writer (Gradle 8.14.3) | dependencies and home                       | 0.40      | estimate: three small projects and the Robolectric 4.16.1 tree |
| `gradle-transforms-v1-`                      | none: excluded                              | 0         | (0.743 to 1.303 each before)                                   |
| `robolectric-modal-system-bars-`             | one                                         | 0.248     | 16:49                                                          |
| other `robolectric-` (three projects)        | one each                                    | 0.90      | estimate: 0.248 per two SDK runtimes                           |
| `fashion-clip-`                              | one                                         | 0.393     | 16:49                                                          |
| `swift-linux-`                               | one                                         | 0.159     | 16:49                                                          |
| `openapi-generator-jar-`                     | one                                         | 0.03      | estimate: one generator jar                                    |
| `cc68-native-android-`                       | client and share-receive APKs               | 0.052     | 16:49                                                          |
| `cc68-native-ios-`                           | one client                                  | 0.15      | estimate: one scanned simulator app                            |
| `native-supabase-`                           | PostgreSQL, Redis, GoTrue, storage-api      | 0.40      | estimate: four builds                                          |
| `setup-go-`, `node-cache-`                   | none: dropped                               | 0         | not in any listing                                             |
| `avd-`                                       | none: dropped                               | 0         | (1.721 before)                                                 |
| `node-modules-v1-` (PR-saved)                | main's lockfile tree                        | 0.657     | all three                                                      |
| `psp-`                                       | history and pins                            | 0.000     | all three                                                      |
| **Measured**                                 |                                             | **4.779** |                                                                |
| **Estimated**                                |                                             | **2.08**  |                                                                |
| **Projected main**                           |                                             | **6.86**  |                                                                |

- AC5 counts seven times the largest per-PR total of this story's own pull request. This pull
  request changes no lockfile, so its expected entries are the `psp-` history (under 0.001 GB):
  6.86 + 7 x 0.001 = 6.87 GB, inside 7 GB. With the earlier 0.15 GB allowance per pull request,
  6.86 + 1.05 = 7.91 GB would exceed it; the measured per-PR total decides, after CI on the pull
  request.
- A pull request that changes the lockfile saves one `node-modules-v1-` entry (0.657 GB), deleted
  when it closes (AC4). Seven such pull requests open at once would add 4.6 GB; AC3 names this
  family as PR-saved and counted, and the prune removes each entry at close.
- The estimates total 2.08 GB of 6.86; the post-merge listing replaces them with measurements.
- AC5's eviction clause ("no `refs/heads/main` entry evicted during the story") can only be judged
  over a window after merge. Main's entries evicted between 16:49 and 17:29 UTC (playwright,
  fashion-clip, swift-linux, robolectric, cc68-native-android) went under the old regime, when
  pull requests and eight Gradle writers still saved; this branch's rules apply only once merged.

## Implementation Notes

- Shared checkout with the TEA session (pane w75:p18): never `git stash`, `git checkout -- <file>`,
  `git reset`, `git add` or commit. TEA owns every test file (`*.test.mjs`, `*.spec.ts`); the
  implementer owns production code, workflows, actions, Maestro YAML and this spec. Leave the
  native follow-ups task to the builder session (it reads the dispatch runs). Any DB, API
  integration or Playwright run needs an isolated DATABASE_URL and PLAYWRIGHT_SKIP_DB_RESET=true;
  prefer not to run them. Check `df -h /` stays above 15 GiB.

## Plan Change Log

- 2026-12-02, implementer (coordinator order): carry items 3 and 6 taken here (Test Store reds
  of android-native 46929123829): dev client Tools button off, Test Store `APP_URL`, logcat
  crash excerpt. A dispatch proves them.
- 2026-12-02, implementer (coordinator order): the projection under Measurements put main at
  6.353 GB with the AVD cache, 7.403 GB with 7 pull requests, so Gradle transforms leave the
  writer's cache and the pr-mobile-e2e AVD cache is dropped (`avd-` removed from MAIN_ONLY).
- 2026-12-02, implementer: more every-ref saves than the Code Map listed. The policy also covers
  the macOS caches of `ios-native-jobs.yml` (`cc68-native-ios-`, `native-supabase-`,
  `setup-go-`, `node-cache-`) and `watchos-native.yml`; their saves and setup caches now AND
  `github.ref == 'refs/heads/main'`. `cc68-native-android-` (share-card dev client and
  share-receive APKs, keyed by the native fingerprint) is PR-saved, like `node-modules-v1`.
  `psp-` is saved inside playwright-smart-parallelization and listed as action-saved.
- 2026-12-02, implementer: the coordinator added four Node Gradle launchers to carry 4
  (`worklets-staged-gradle.mjs`, `story68-fallback-focus.mjs`, `story69-share-sheet.mjs` x2,
  `run-story68-native.mjs`); all now run `gradle-resolution-retry.mjs -- <gradlew>`.
- 2026-12-02, implementer: the refresh also saves the browser-acceptance Ubuntu packages and the
  OpenAPI generator jar (contract-testing's jar step skips pushes, so main had no saver), and
  checks each key after saving with a lookup and a failing check step (fail-on-cache-miss is
  reserved for protected handoff keys by `prune-actions-cache.test.mjs`).
- 2026-12-02, implementer: the daily prune deletes `refs/heads/main` `gradle-home-v1|...|<job>`
  entries of any job other than `GRADLE_WRITER` (`scripts/ci/gradle-cache-writer.mjs`). Read-only
  jobs kept restoring their own old home entry, which kept the dependency and transform entries it
  names alive; without this, one writer would not shrink main's 6.3 GB of Gradle entries.
- 2026-12-02, implementer: apt budget floor is 10 s (TEA F3); a cut primary runs a bounded
  `dpkg --configure -a` before the fallback (TEA F1); the error names "package files held",
  restored files included (TEA F2).

## Review Triage Log

Pass 1, 2026-12-02: Quick lens (independent Claude subagent) and Antigravity full review
(`backlog-coord/8.15-review.md`, 4 High, 5 Medium, 4 Low). Verdicts: 13 patch, 0 false, 0 deferred.

| Finding                                                                                          | Verdict | Route and evidence                                                   |
| ------------------------------------------------------------------------------------------------ | ------- | -------------------------------------------------------------------- |
| H1 log redaction leaks auth schemes, quoted secrets, userinfo, F/DEBUG dumps                     | high    | patch (TEA): redactLogLine and keepCrashLine rewritten, CRASH-10..14 |
| H2 prune wipes Gradle homes without a writer entry; 48 h prune drops main-only; 8.14.3 jobs cold | high    | patch: writer-home gate, newest per group kept, Robolectric writer   |
| H3 held bytes unreadable under \_apt 0700; mirror+file sources mishandled                        | high    | patch: sudo find with fallback, mirror+file named and rewritten      |
| H4 policy test bypasses (gradle wrappers, timeout lines, retry stub, repeat blocks, setup-go)    | high    | patch: tests hardened (TEA), setup-go missing cache counts as a save |
| Quick: 300 s budget applied to every apt caller                                                  | medium  | patch: budget and fallback opt-in, browser step sets 300             |
| Quick: fallback mirror known to time out                                                         | medium  | patch: two-mirror mirror+file list                                   |
| Quick: dpkg lock held after the grace kill                                                       | medium  | patch: DPkg::Lock::Timeout and a retried repair                      |
| M1 crash excerpt keeps the oldest 60 lines                                                       | medium  | patch (TEA): app crash with Caused by first, newest frames           |
| M2 / Quick AC5 not yet measured on the PR                                                        | medium  | patch: full projection recorded; PR and post-merge listing pending   |
| M3 cc68-native-android classed PR-saved                                                          | medium  | patch: main-only, saves main-guarded                                 |
| M4 main saves lack continue-on-error                                                             | medium  | patch: all 24 main-only saves                                        |
| M5 / Quick AC8 cross-links missing                                                               | medium  | patch: Step 118 links added                                          |
| L1 inventory restorers wrong                                                                     | low     | patch: Linux-only filter, psp restorers                              |
| L2 prune client has no timeout, stops on first error                                             | low     | patch: 30 s signal, one retry, continue                              |
| L3 relaunch test matches comments                                                                | low     | patch (TEA)                                                          |
| L4 / Quick carry 7 and carry 1 diagnostics open                                                  | low     | patch (TEA): status bar check, PS-2 read diagnostics                 |
| Quick: Step 118 contrast sentences, inventory cell width                                         | low     | patch: rewritten                                                     |

## Verification

**Commands:**

- `node --test scripts/ci/cache-policy.test.mjs scripts/ci/prune-actions-cache.test.mjs scripts/ci/apt-install.test.mjs scripts/ci/gradle-unwrapped.test.mjs scripts/lib/maestro-closed-trace.test.mjs` -- expected: pass.
- `git grep -l` the specs reading each changed workflow/action, run them all -- expected: pass.
- `node scripts/ci/node-test-gate.mjs` native-harness suite -- expected: pass.
- After CI on the PR: AC5 computation from the cache listing -- expected: <= 7 GB, no main entry evicted.
