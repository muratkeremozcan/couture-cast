# Mobilewright migration plan

Updated: 2026-12-29: Maestro leaves automatic CI at once, so the shadow stage, the rollback switch and
the two-week wait are gone. First version written after the pilot at `c00393942`.

This plan moves the native UI tests from Maestro to Mobilewright. It is Epic 10 in
[epics.md](epics.md), with 22 stories, CC-10.1 to CC-10.22. A coordinator session runs it and
hands stories to subagents. The acceptance criteria here and in `epics.md` are the same text. If
they ever differ, `epics.md` wins.

## 1. The plan in short

- Owner decision, 2026-12-29: Maestro CI jobs "are the biggest liability, and we should plain disable
  them until, and probably even after, migration is over". The files may stay as a case study.
- The first change takes every Maestro job out of pull requests, pushes and schedules. From then until
  its story lands, a journey has no automatic native UI check. Section 7 lists the gap.
- Build a shared kit and a reusable app first. Then prove the unknowns and turn on the pull request
  gate early. Then move the 41 root flows and the native journeys in parallel.
- A spec gates pull requests once it has its assertions, its negative control and 10 of 10 on fresh
  emulators.
- The generic suite should cost about 110 job minutes per pull request. The Maestro suite cost about 210. This is an estimate. Section 5 has the arithmetic.
- At most three stories are open at once.
- The largest open risk is iOS on GitHub's Macs. CC-10.5 answers it early, and the Android work does
  not wait for the answer.

## 2. What the code says today

These facts were checked in the code, in GitHub Actions or in the installed package on 2026-12-29.

| Fact                                                                                                                                          | Effect on the plan                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| The pilot runs one spec with one backend per run, and its config matches only `signin.spec.ts`.                                               | CC-10.1 comes first.                                                                                               |
| The development token works only when `__DEV__` is true (`apps/mobile/src/lib/mobile-auth.ts`).                                               | Every member test signs in with a real emailed code.                                                               |
| The fixture photo buttons also need `__DEV__`.                                                                                                | Four flows need the system photo picker.                                                                           |
| The standalone app has its API address (`127.0.0.1:4088`) and auth address built in.                                                          | Android runs share a Mac through `adb reverse`. Only one iOS backend fits on a Mac.                                |
| `scripts/ci/lanes.mjs` has no entry for `mobilewright/**`, and an unclaimed file wakes every lane.                                            | Without CC-10.1, each port pull request would wake every lane.                                                     |
| `mobilewright test` 1.5.0 rejects `--add-reporter`, which is what `$PSP_ARGS` contains. The reply is `unknown option`.                        | CI calls the Playwright runner directly. CC-10.8 proves it.                                                        |
| Mobilewright has no picture comparison, relative position or id pattern locator, and no permission grant.                                     | The kit adds small helpers, and known ids come from the fixture.                                                   |
| `fill()` replaces the text on Android through accessibility.                                                                                  | The kit adds an append action for the counter checks.                                                              |
| `ios-shard`, `ios-expo-go` and `ios-story65` never passed a nightly on the latest iOS. The workflow blames the three-core Mac.                | iOS gets a proof before any schedule.                                                                              |
| Generic root flows run on iOS only on a developer's Mac.                                                                                      | iOS in CI would be new coverage. Losing it is no regression.                                                       |
| The Actions cache on main measured 8.09 GB. The policy limit is 7 GB.                                                                         | CC-10.2 frees space before it adds a cache.                                                                        |
| The one required check, `gate`, watches every workflow.                                                                                       | The switch needs no change to branch rules.                                                                        |
| The pilot runs Mobilewright 1.6.0, which says it keeps TalkBack running.                                                                      | CC-10.6 checks the claim. No upgrade while ports are open.                                                         |
| A slow emulator boot can leave "System UI isn't responding" over the app. Two of 18 fresh emulators failed every run until setup answered it. | Every Android setup calls `settle()` in `support/device.mjs`. A dialog in the middle of a test is not covered yet. |
| `keyboard.hide()` timed out in the driver on Android and iOS.                                                                                 | No helper or spec calls it.                                                                                        |

## 3. Unknowns to settle first

| Unknown                         | Story   | How it is proven                                   | If it fails                            |
| ------------------------------- | ------- | -------------------------------------------------- | -------------------------------------- |
| Member sign-in without a token  | CC-10.3 | 300 sign-ins, at most one failure                  | One session per shard                  |
| Guest first launch              | CC-10.3 | Cleared data, signed-out welcome, both guest flows | Fresh device per guest test            |
| iOS keychain reset              | CC-10.3 | 20 resets in a row show signed-out Home            | New simulator per guest test           |
| Permissions and location        | CC-10.4 | Deny, then grant, with weather double checks       | `adb` or `simctl` grants before launch |
| Camera and photo picker         | CC-10.4 | Pick a known picture and match its bytes           | Fixture button in isolated builds only |
| Deep links                      | CC-10.4 | App scheme, open and closed app, invalid link      | `adb am start` and `simctl openurl`    |
| Small-phone pictures            | CC-10.7 | Twelve pictures through the existing comparator    | Flow is retained, checked by hand      |
| Share sheet and export          | CC-10.6 | One new PNG with the approved hash                 | Journey is retained, checked by hand   |
| Debug client                    | CC-10.6 | 20 opens and sign-ins on API 36                    | Native journeys move to Release builds |
| iOS in CI                       | CC-10.5 | Five green hosted runs, 100 fills                  | iOS stays manual                       |
| Smart sharding with this runner | CC-10.8 | Exactly-once check across six shards               | Upstream fix, then native `--shard`    |
| Reusing a built app             | CC-10.2 | New JavaScript in a cached shell                   | Cache the finished app only            |

**Checkpoint after wave 1.** The coordinator reads the wave 1 results before any bulk port starts.
Sign-in, photos, links and sharding must have a working answer on Android. A failed iOS proof does
not stop Android. If Android sign-in stays below 299 of 300 even with one session per shard, stop
and report to the owner.

## 4. How it will work

### Layout

```text
mobilewright/
  mobilewright.config.ts      projects: android, visual, ios
  run.mjs, ci.sh              start the backend once, then call the runner
  fixtures/                   backend, member, guest, evidence
  support/                    device, local backend, os/, actions/, visual/
  screens/                    one small file per app area
  tests/<area>/<flow>.spec.ts one spec per Maestro root flow, same base name
  native/<journey>/           steps for the nightly journeys
  coverage/                   check.mjs and one file per retained journey
  snapshots/shell-visual/     twelve pictures from the standalone app
```

- **One spec per old flow.** The base name stays the case key, and smart sharding splits by file.
- **Coverage without a shared list.** Each spec names the Maestro file it replaces in an
  annotation. The check reads specs and folders, so two stories never edit the same list.
- **One member per test.** Setup creates and seeds the member through the API. The app signs in
  through its real screens. Teardown deletes everything.
- **One backend per shard.** The database, API, workers, weather double and auth proxy start once.
  Community rows that all members share keep the current per-flow hooks, and each emulator has one
  worker, so tests do not overlap.
- **Same device as today.** The gate keeps `medium_phone` on API 34. Pictures keep `small_phone`.
  Native lanes keep API 32 and 36. Changing the phone and the tool together would hide the cause of
  a failure.
- **Native journeys keep their Node runners.** Those scripts mix device steps with `adb`, installs
  and evidence. They call Mobilewright as a library over one open connection.
- **Playwright utilities** stay the default for API calls, polling and logs, as in the pilot.

### CI shape

1. `lanes` decides what runs.
2. `app` prepares one standalone APK. It restores the native shell when native inputs are
   unchanged, exports the JavaScript, signs, scans and uploads one file with its SHA-256.
3. Six device shards download the same file, start one emulator and one backend each, and run
   their part of the suite with `$PSP_ARGS`.
4. One visual shard runs on `small_phone`.
5. `finish` checks that every test ran exactly once and posts one report.

The native shell joins the existing fingerprint key from `scripts/ci/native-build-cache.mjs`.
JavaScript is not part of that key. The new cache family is PR-saved: main holds the entry that pull
requests restore, and only a pull request that changes native code saves its own. The current
development client entry is 45 MB. The Release shell size is unknown and is measured in CC-10.2.

A pull request that changes native code pays the full build first. Its result then takes about 31
minutes plus queue time. Each job still ends within 20 minutes. See owner decision 3.

## 5. Cost estimate

**Maestro, before it was turned off:** the last 30 pull request runs used 210 job minutes at the median
([history](../test-artifacts/mobilewright/history/README.md)).

**Measured inputs**

- 37 member flows take 4,871 s on Maestro and Expo Go (`scripts/maestro-flow-durations.json`).
- `sanity` plus the garment edit take 253 s there. In the pilot, sign-in plus the same two journeys
  took 42 s of screen time at the median, and sign-in alone took 17 s. The two journeys therefore
  took about 26 s, a ratio of 0.10.
- Pilot device jobs spent 232 to 286 s on setup before the emulator step.
- The full app build job took 807 s and 935 s. The owner's recorded range is 13 to 17 minutes.

**Assumptions**

- The other flows reach a ratio of 0.30. The measured 0.10 comes from two flows only.
- Each member test adds 35 s for account setup, sign-in and cleanup.
- Two guest tests add 150 s in total.
- Fixed time per device job is 7 minutes: 4.8 setup, 1 emulator boot, 0.6 backend, 0.6 upload.
- Preparing the app takes 5 minutes with a cached shell and 17 without.

**Arithmetic for six device shards**

```text
tests    4871 x 0.30 + 37 x 35 + 150 = 2906 s = 48.4 min
shard    48.4 / 6 + 7               = 15.1 min
devices  15.1 x 6                   = 90 min
visual   7 + 5                      = 12 min
other    lanes, finish, report      =  3 min
total    90 + 12 + 3 + 5            = about 110 min, cached shell
total    90 + 12 + 3 + 17           = about 122 min, full build
```

| Ratio | Six shards, slowest | Total, cached shell | Total, full build |
| ----: | ------------------: | ------------------: | ----------------: |
|  0.15 |            13.0 min |                  98 |               110 |
|  0.30 |            15.1 min |                 110 |               122 |
|  0.50 |            17.8 min |                 127 |               139 |

At a ratio of 0.50 the suite moves to eight shards: 15.1 minutes for the slowest and about 141
in total. Expected saving on a normal pull request: about 100 job minutes, 48%. Wall time with a
cached shell is about 20 minutes before queueing.

**During the migration** pull requests that change the app run every accepted spec, so the cost grows
with the ports. Port pull requests run their changed specs. The full suite also runs nightly.

**iOS** has no estimate. No hosted setup time exists for this suite. CC-10.5 records one.

## 6. File ownership

- A story edits only the files listed for it. If it needs another file, it asks the coordinator.
- After CC-10.1 merges, `mobilewright/fixtures`, `support/actions`, `run.mjs` and the config are
  shared. A change there goes in its own small commit, and the coordinator tells the other open
  stories before it is pushed. The named owners in section 10 come first.
- Two files are edited by every story: `sprint-status.yaml` and `learning-path-step-by-step.md`.
  The coordinator edits the first. Each story adds its learning-path step in its last commit before
  merging, using its reserved number, 131 to 152.
- New Mobilewright helpers live under `mobilewright/`. A file under `scripts/**` or `.github/**`
  wakes every lane, so only the stories that own such files change them.
- Each story works in its own worktree. Red proofs with planted bugs use a throwaway worktree.

## 7. How a spec becomes a gate

| Stage    | Starts when                                                 | Ends when                                                                                                                                                               |
| -------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Port  | Its wave 1 helper is proven                                 | The new spec passes 10 of 10 on fresh emulators across two or more runners, its planted bugs fail at the right assertion, and an independent reviewer accepted the list |
| B. Gate  | Its story merges                                            | It stays. A failure gets a cause before the next port merges                                                                                                            |
| C. Close | All root flows and native journeys are replaced or retained | CC-10.22 labels `maestro/` as a case study and removes what still costs CI time                                                                                         |

**Native journeys** turn their nightly job back on after three green manual runs in a row and their
negative controls.

**Fresh emulators only.** No other test tool may run beside a measurement. The pilot's first 130 of
130 hid a real failure, because Maestro had warmed up the same emulator.

**What 10 of 10 proves.** It leaves a 95% upper limit of about 26% per spec, so it only screens out
bad specs. The sign-in step that every spec shares gets 300 runs in CC-10.3. The nightly history then
adds the rest.

**No second tool.** There is no switch back to Maestro. An unexplained failure in the gate is fixed
before new ports merge.

### What has no automatic check until its story lands

| Journeys                                                        | Last automatic run     | Back with                                   |
| --------------------------------------------------------------- | ---------------------- | ------------------------------------------- |
| 40 root flows on Android                                        | Pull requests and main | CC-10.3, CC-10.4, CC-10.7, CC-10.9 to 10.14 |
| `share-card-export` and the story 6.8 share card matrix         | Main and nightly       | CC-10.6, CC-10.17                           |
| Notification taps, session restore, sign-out and account switch | Main and nightly       | CC-10.18                                    |
| Google sign-in, network timeout, iOS first launch               | Nightly                | CC-10.19                                    |
| Live font scale, account deletion                               | Nightly                | CC-10.20, CC-10.16                          |
| Memory against the SDK 55 control                               | Nightly                | CC-10.20                                    |
| Test Store purchases, upgrade over an older app                 | Nightly                | CC-10.21                                    |

**Checks lost with the jobs.** The Android and iOS debug client builds with their secret scans, the
share-receive and TalkBack test APK builds, the Release watch app launch and the local network key
check on the iOS Release test build ran only inside those jobs. CC-10.6 brings back the debug client
build, CC-10.17 the receiver and TalkBack builds, CC-10.21 the watch launch and the key check.

**Mobile releases.** `scripts/ci/nightly-memory.mjs` refuses a release when the newest nightly memory
measurement of main is over the limit. Its measurements expire after seven days. After that it lets
the last accepted lift stand, so a memory regression would no longer stop a release. CC-10.20 closes
this gap and therefore runs as early as CC-10.16 allows.

## 8. Waves

```mermaid
flowchart LR
  P[Pilot merged] --> M[Maestro out of automatic CI]
  P --> A1[10.1 Kit]
  P --> A2[10.2 App build]
  A1 --> B[10.3 Auth<br/>10.4 Device services<br/>10.5 iOS proof]
  A2 --> B
  B --> C[10.8 CI lane<br/>10.6 Debug client and share<br/>10.7 Pictures]
  C --> G[10.15 Gate]
  G --> K{Checkpoint}
  K --> F[10.16 Shared native sign-in]
  K --> D[10.9 Navigation<br/>10.10 Closet<br/>10.14 Premium<br/>10.11 Capsules<br/>10.12 Community<br/>10.13 Spotlight]
  F --> I[10.20 Live font and memory]
  I --> H[10.17 Share card<br/>10.18 Notifications<br/>10.19 Google<br/>10.21 Test Store]
  D --> Z[10.22 Close the case study]
  H --> Z
```

| Wave       | Stories                    | At once | Notes                                                                                |
| ---------- | -------------------------- | ------: | ------------------------------------------------------------------------------------ |
| First      | Maestro out of CI          |       1 | Ships with this plan. 10.1 and 10.2 start once its pull request is open.             |
| 0          | 10.1, 10.2                 |       2 | 10.2 owns `mobilewright.yml`. 10.1 owns the rest of `mobilewright/`.                 |
| 1a         | 10.3, 10.4, 10.5           |       3 | 10.5 gets the simulator. The others get one emulator each.                           |
| 1b         | 10.8, 10.6, 10.7           |       3 | 10.8 starts first and takes over `mobilewright.yml`. 10.15 follows it.               |
| 1c         | 10.15                      |       1 | Takes the first free place after 10.3 and 10.8 merge.                                |
| Checkpoint | none                       |       0 | Coordinator reads the results and updates this plan. No bulk port starts before it.  |
| 2a         | 10.16, 10.9, 10.10         |       3 | 10.16 opens the way to 10.20.                                                        |
| 2b         | 10.20                      |       3 | Takes the first free place after 10.16, for the memory check before mobile releases. |
| 2c         | 10.14, 10.11, 10.12, 10.13 |       3 | Start each one as a place becomes free.                                              |
| 3          | 10.17, 10.18, 10.19, 10.21 |       3 | One manual native run at a time.                                                     |
| 4          | 10.22                      |       1 | Strictly alone.                                                                      |

**Why three.** GitHub gives the account 20 jobs at once. Device jobs already waited 14 minutes at
the median and 52 at p95. The Mac can hold two emulators and one simulator beside three builders.
The fixed app ports allow only one iOS backend.

**Strictly serial:** 10.1 and 10.2 before everything else; the checkpoint; 10.16 before every other
native journey; 10.22.

**Rules for the coordinator**

- Push each story once its specs pass locally on one device, then fix CI in the same pull request.
- Do not start manual native runs for two stories at the same time.
- Run iOS checks one after another on the Mac.
- Every new or changed test file is written with `bmad-tea-automate` and passes
  `bmad-tea-test-review` before it is committed or pushed (owner rule, 2026-12-29).
- Use `@seontechnologies/playwright-utils` for API calls, polling, logs and burn-in. A hand-written
  helper needs a reason that the library cannot cover.
- Native journey pull requests touch `scripts/**` and wake every lane. Batch their pushes.

## 9. Where each flow goes

Auth is `member` for a new signed-in member per test and `guest` for a cleared, signed-out app. All
root flows run on Android in CI. iOS runs follow CC-10.5. "Checks" lists fixture changes and
server checks that must survive.

### Root flows

| Maestro root flow                       | New spec under `mobilewright/tests/`               | Story      | Auth   | Checks                                             | Risk                                 |
| --------------------------------------- | -------------------------------------------------- | ---------- | ------ | -------------------------------------------------- | ------------------------------------ |
| `accessibility-hardening`               | `navigation/accessibility-hardening`               | 10.9       | member | No writes                                          | Checked state of the swap option     |
| `analytics`                             | `navigation/analytics`                             | 10.9       | member | Diagnostics flag in the test build                 | Text only locators                   |
| `chip-navigation-bottom-nav`            | `navigation/chip-navigation-bottom-nav`            | 10.9       | member | No writes                                          | Low                                  |
| `commerce-affiliate`                    | `commerce/commerce-affiliate`                      | 10.13      | member | Preference reset; two relaunches with cleared data | Longest flow, positions              |
| `community-comments`                    | `community/community-comments`                     | 10.12      | member | Seeds and removes a long root                      | Keyboard, text in parts              |
| `community-feed`                        | `community/community-feed`                         | 10.12      | member | Report and draft are never sent                    | Swipes, keyboard, counters           |
| `community-reactions`                   | `community/community-reactions`                    | 10.12      | member | Reaction rows reset                                | Shared post counts                   |
| `community-share-card-face-cover`       | `community/community-share-card-face-cover`        | 10.12      | member | Seeds and removes a post and image                 | Behaves differently outside Expo Go  |
| `community-spotlight`                   | `spotlight/community-spotlight`                    | 10.13      | member | Seeded ranking                                     | Long scroll, positions               |
| `community-sponsored-highlights`        | `spotlight/community-sponsored-highlights`         | 10.13      | member | Click record                                       | In-app browser                       |
| `deep-link-handling`                    | `links/deep-link-handling`                         | 10.4       | member | Owned alert id                                     | App scheme in place of Expo URL      |
| `five-tab-navigation`                   | `navigation/five-tab-navigation`                   | 10.9       | member | No writes                                          | Tab positions                        |
| `garment-capsule-create-flow`           | `capsules/garment-capsule-create-flow`             | 10.11      | member | Creates and deletes a capsule                      | Typing, long list                    |
| `garment-capsule-localization-flow`     | `capsules/garment-capsule-localization-flow`       | 10.11      | member | Language reset                                     | Turkish text                         |
| `garment-capsule-repair-flow`           | `capsules/garment-capsule-repair-flow`             | 10.11      | member | Seeded broken capsule                              | Optional checks become required      |
| `garment-capture-flow`                  | `wardrobe/garment-capture-flow`                    | 10.4       | member | Clears imports; saves three                        | System photo picker                  |
| `garment-delete-flow`                   | `wardrobe/garment-delete-flow`                     | 10.10      | member | Seeds a dress; polls the server                    | Undo time window                     |
| `garment-detail-tag-edit-flow`          | `wardrobe/garment-detail-tag-edit-flow`            | 10.10      | member | Material read before and after                     | Ported in the pilot                  |
| `garment-smart-tagging-flow`            | `wardrobe/garment-smart-tagging-flow`              | 10.10      | member | Tagging worker                                     | Picker, worker wait                  |
| `guest-preview`                         | `guest/guest-preview`                              | 10.3       | guest  | Cleared app                                        | First launch, long scroll            |
| `guest-preview-conversion`              | `guest/guest-preview-conversion`                   | 10.3       | guest  | Real signup, code, database proof, cleanup         | Code never in artifacts              |
| `hero-experience`                       | `today/hero-experience`                            | 10.9       | member | No writes                                          | Low                                  |
| `home-spotlight-teaser`                 | `spotlight/home-spotlight-teaser`                  | 10.13      | member | Seeded image                                       | Focus markers, Android back          |
| `localization`                          | `today/localization`                               | 10.9       | member | Language reset                                     | Turkish text                         |
| `location-capture`                      | `location/location-capture`                        | 10.4       | member | Clears places; restores Chicago; weather calls     | Typing with focus                    |
| `location-use-my-location`              | `location/location-use-my-location`                | 10.4       | member | Clears places; rounded lookup                      | Permission dialog, position          |
| `palette-advisor`                       | `premium/palette-advisor`                          | 10.14      | member | No writes                                          | Low                                  |
| `palette-advisor-entitled`              | `premium/palette-advisor-entitled`                 | 10.14      | member | Adds plan; consent row; cleanup                    | Low                                  |
| `premium-planner`                       | `premium/premium-planner`                          | 10.14      | member | No writes                                          | Low                                  |
| `premium-planner-week`                  | `premium/premium-planner-week`                     | 10.14      | member | Adds plan; seven stored days; cleanup              | Reshuffle check                      |
| `premium-subscription`                  | `premium/premium-subscription`                     | 10.14      | member | No writes                                          | Different cause for the same message |
| `premium-theme-gallery`                 | `premium/premium-theme-gallery`                    | 10.14      | member | Adds plan; cleanup                                 | Low                                  |
| `premium-theme-locked`                  | `premium/premium-theme-locked`                     | 10.14      | member | No writes                                          | Low                                  |
| `sanity`                                | `navigation/sanity`                                | 10.1, 10.9 | member | No writes                                          | Ported in the pilot                  |
| `share-card-export`                     | `share/share-card-export`                          | 10.6       | member | One new PNG, hash, empty cache                     | Own emulator, API 36                 |
| `shell-visual-snapshots`                | `visual/shell-visual-snapshots`                    | 10.7       | member | Today fixtures, theme, text size, status bar       | Small phone, new pictures            |
| `style-my-closet`                       | `looks/style-my-closet`                            | 10.11      | member | Creates a garment and a look                       | System photo picker                  |
| `wardrobe-onboarding-flow`              | `onboarding/wardrobe-onboarding-flow`              | 10.10      | member | Onboarding reset                                   | Camera and photo access              |
| `wardrobe-onboarding-localization-flow` | `onboarding/wardrobe-onboarding-localization-flow` | 10.10      | member | Onboarding and language reset                      | Turkish text                         |
| `wardrobe-onboarding-my-form-flow`      | `onboarding/wardrobe-onboarding-my-form-flow`      | 10.10      | member | Adds and removes a photo                           | System photo picker                  |
| `widget-deep-link`                      | `links/widget-deep-link`                           | 10.9       | member | No writes                                          | App scheme, closed app               |

`share-card-export` runs on an emulator of its own beside the others, on pull requests too, so the pull
request suite has all 41 specs. It takes one emulator for about ten minutes, and the card it checks is
part of the app that the gate protects.

Count: 39 flows on both platforms and two on Android only (`community-share-card-face-cover`,
`shell-visual-snapshots`). None stays on another tool by plan. A failed proof in section 3 can
change that for its own flow.

### Native journeys

| Maestro folder                       | Runner                        | Story         | Platforms in CI today                                    | Risk or note                                |
| ------------------------------------ | ----------------------------- | ------------- | -------------------------------------------------------- | ------------------------------------------- |
| `story65`: open app, locale, sign-in | shared by most native runners | 10.16         | Android nightly, iOS                                     | Lost its driver in three recorded nightlies |
| `story65`: notifications, session    | `run-story65-native.mjs`      | 10.18         | Android nightly and on main; iOS manual                  | Notification shade, closed app              |
| `story67`                            | `run-story67-talkback.mjs`    | 10.18         | None; local evidence                                     | TalkBack with a live driver                 |
| `story68`                            | `run-story68-native.mjs`      | 10.17         | Android 32 and 36 on main and nightly; iOS shards manual | Exact timing, receiver app                  |
| `story68/expo-go-*`                  | same, `expo-go-proof`         | 10.17         | iOS manual                                               | Retired under owner decision 2              |
| `account-deletion`                   | same, `delete-account`        | 10.16         | Android and iOS nightly, inside the live font jobs       | Real code, database request row             |
| `google-sign-in`                     | `run-google-native.mjs`       | 10.19         | Android nightly                                          | Chrome first run                            |
| `network-timeout`                    | `android-network-timeout.sh`  | 10.19         | Android nightly                                          | Needs the debug client and Metro            |
| `ios-compat`                         | `ios-compat.mjs`              | 10.19         | iOS nightly                                              | One screen check                            |
| `live-font`                          | `run-live-font-proof.mjs`     | 10.20         | Android and iOS nightly                                  | Driver may change timing                    |
| `memory`                             | `run-memory-journey.mjs`      | 10.20         | Android and iOS nightly, inside the upgrade jobs         | Driver may change memory                    |
| `test-store`                         | `run-test-store-journey.mjs`  | 10.21         | Android and iOS nightly                                  | Store keys, long legs                       |
| `upgrade`                            | `run-upgrade-journey.mjs`     | 10.21         | Android and iOS nightly                                  | Older app versions                          |
| `guest-preview`                      | second half of the conversion | 10.3          | Android on pull requests                                 | Merged into one spec                        |
| `subflows`                           | used by the root flows        | 10.1 to 10.14 | With their callers                                       | Expo Go steps disappear                     |
| `snapshots/shell-visual`             | comparator                    | 10.7          | Android on pull requests                                 | New pictures, same limits                   |

### Kept on their own tools

- `watchos-native.yml` and `maestro/watchos-validation.md`: Swift tests and a written check. Neither
  uses a Maestro flow. The document moves to `docs/qa/` in CC-10.22.
- Widget, accessibility focus, modal bar and text layout tests: native unit and device tests without
  Maestro.
- Memory sampling, picture comparison, resource extraction and receiver apps: evidence tools that
  stay as they are. Only the driver changes.

## 10. Stories

### CC-10.1: Shared Mobilewright test kit

**Goal:** Give every later story a stable base and separate files to work in.

- **Wave:** 0. **Learning-path step:** 131.
- **Depends on:** the pilot pull request (branch `test/mobilewright-android-poc`) merged.
- **Scope:** Move the pilot specs into area folders. Turn `run.mjs` into a launcher that starts
  the backend once and calls the runner. Add the `member` fixture, small shared actions (append
  text, locale, open a tab, compare positions), the coverage check, and typecheck and lint wiring.
  Add `mobilewright/**` to `OWNED_BY_PATH_FILTERS` in `scripts/ci/lanes.mjs`, as `k6/**` is today;
  the workflow's own path filter then decides when it runs. Extract identity and seed code from
  `run-maestro.mjs`. Keep `settle()` before the first test and prove it with a forced dialog. Decide
  how a dialog that appears during a test is answered.
- **Owned files:** `mobilewright/**` (all, for this story only); `scripts/run-maestro.mjs`; new
  `scripts/lib/mobile-e2e-identity.mjs`; `scripts/lib/mobile-e2e-flow-state.mjs`;
  `scripts/e2e-share-card/{prepare,auth,cleanup}.mjs`; `scripts/ci/lanes.mjs` and its tests; root
  `package.json`.
- **Risk:** The Story 6.8 harness starts the API without workers and seeds San Francisco. The
  generic suite needs workers, the closet import fixture and Chicago. Merge the two setups in the
  shared module and keep the 6.8 callers unchanged.
- **CI proof:** The pilot specs pass 10 of 10 on GitHub Actions. The unit tests of
  `run-maestro.mjs` and the Story 6.8 harness stay green. No Maestro job runs. Member setup takes at most 15 s at p95; record the number.

Acceptance criteria:

1. Given the merged pilot, when this story lands, then the folders in section 6 of the migration
   plan exist, `signin.spec.ts` is split into `tests/auth/signin.spec.ts`,
   `tests/navigation/sanity.spec.ts` and `tests/wardrobe/garment-detail-tag-edit-flow.spec.ts`,
   and every assertion of the pilot is still present.
2. Given one job, when it runs several specs, then the database, API, workers, weather double and
   auth proxy start once, and each test gets its own new member through the `member` fixture. The
   fixture seeds the same location, ritual, alert, four garments and capsule as
   `scripts/run-maestro.mjs`, from one extracted module that both runners import.
3. Given a passing, failing or interrupted test, when it ends, then its member, Auth user,
   garments and storage objects are gone. A leak fails the run by name.
4. Given two Android emulators on one Mac, when two runs start together, then each has its own
   host ports through `adb reverse` and both pass.
5. Given a spec, when the coverage check runs, then it reads the Maestro file named in the spec's
   `replaces` annotation and fails on an unmapped root flow, a duplicate claim or a missing file.
   It passes for a flow listed as pending or retained with a reason.
6. Given a pull request that changes only `mobilewright/**`, when lanes are planned, then only the
   Mobilewright, typecheck and lint work runs.
7. Negative control: a seed that throws, a wrong APK hash, a stale session, an empty test list and
   a test that leaves a member behind each turn the run red with a distinct error.

### CC-10.2: Build the standalone app once and reuse it

**Goal:** Remove most of the build wait and make one file the source for every shard.

- **Wave:** 0. **Learning-path step:** 132.
- **Depends on:** the pilot pull request merged.
- **Scope:** Prove app repacking with `@expo/repack-app` 0.11.0 first, on Android and on an iOS
  simulator app. If it fails, inject the Hermes bundle and `app.config` with the SDK tools
  (`zipalign`, `apksigner`, `codesign`). If both fail, cache the finished app by a key that also
  covers JavaScript, and record the slower result. Set
  `EXPO_PUBLIC_MOBILE_ANALYTICS_DIAGNOSTICS=1` for this test build; the analytics flow needs it.
- **Owned files:** `.github/workflows/mobilewright.yml`; new `.github/actions/standalone-app/`;
  new `scripts/ci/standalone-app.mjs` and its test; `scripts/ci/native-build-cache.mjs`;
  `scripts/ci/cache-families.mjs` and policy tests; `scripts/ci/native-ios-app-secret-scan.mjs`.
- **Risk:** A reused shell can hide a native mismatch. The key covers the Expo fingerprint, and
  one nightly run always builds from scratch and compares results. Repacking is unproven in this
  repo.
- **CI proof:** One cold run and two reuse runs with times. The JavaScript change shown on the
  emulator. Cache listing before and after.

Acceptance criteria:

1. Given unchanged native inputs, when a job needs the app, then it restores the cached native
   shell, exports this commit's JavaScript, puts it in the app, signs it and finishes in at most 6
   minutes at p95 over ten runs.
2. Given a changed native fingerprint, generator version, harness build file or toolchain, when
   the key is computed, then it differs from the cached one and a full build runs. The key reuses
   `scripts/ci/native-build-cache.mjs`, with a new family for the Release shell.
3. Given a prepared app, when shards download it, then all of them verify one SHA-256, the commit
   it was built from, the package id, the non-debuggable flag and the local URLs.
4. Given the prepared app, when the secret scan reads it, then no token, service key or Test Store
   key is present. The scan reads the final signed file.
5. Given the cache policy, when its tests run, then the new family is listed, main plus seven pull
   requests stays within 7 GB, and the measured listing is in the spec. Main measured 8.09 GB on
   2026-12-29, so superseded Gradle entries are removed first.
6. Negative control: a text change in one screen appears in the reused app, and a shell whose
   JavaScript was not replaced fails the commit check.

### CC-10.3: Real sign-in and first launch in every test

**Goal:** Settle the hardest unknown: auth without the development token.

- **Wave:** 1a. **Learning-path step:** 133.
- **Depends on:** CC-10.1 and CC-10.2.
- **Scope:** Harden sign-in and add the guest fixture. Port the two guest flows. The conversion
  test reads its code through the owned auth proxy; keep one check that local Auth delivers mail
  through Mailpit, because the Maestro flow proves that today.
- **Owned files:** `mobilewright/fixtures/{member,guest}.ts`; `mobilewright/tests/auth/**`;
  `mobilewright/tests/guest/**`; `mobilewright/support/ios-reset.mjs`.
- **Risk:** Every member test now depends on sign-in. After its fixes the pilot passed 108 of
  108 CI runs on 18 fresh emulators, which still allows about 3.4%. That rate would break most suite
  runs, so the 300-run check comes first. Use fresh emulators and no Maestro beside it: a shared
  emulator hid the boot dialog in the pilot's first comparison.
- **CI proof:** The 300 sign-in run, both guest specs 10 of 10, and the stale-session red run. The
  iOS reset proof is local until CC-10.5.

Acceptance criteria:

1. Given a member test, when it starts on cleared app data, then the fixture signs in through the
   email and code fields and the backend confirms a new session for that exact member. No token is
   in the app, launch arguments or logs.
2. Given 300 sign-ins across at least three GitHub runners with retries off, when they finish,
   then at most one fails, p95 is at most 25 s, and every failure has a cause. If two or more
   fail, one session per shard becomes the default and tests that need cleared data sign in again.
3. Given a guest test on Android, when it starts, then app data is clear and Home shows the
   signed-out welcome. `guest-preview` and `guest-preview-conversion` are ported with every
   assertion, including the database proof and account cleanup.
4. Given an iOS simulator that held a session, when it is reset with `simctl keychain reset` and
   cleared app data, then the first launch is signed out, 20 times in a row. If that fails, a new
   simulator per guest test is the rule.
5. Given a finished run, when the artifact scan reads the reports, then no issued code or email
   address is present.
6. Negative control: a member session left in the keychain or in app data fails the guest test at
   the signed-out welcome.

### CC-10.4: Permissions, location, photos and links

**Goal:** Prove the operating system features the generic flows need.

- **Wave:** 1a. **Learning-path step:** 134.
- **Depends on:** CC-10.1 and CC-10.2.
- **Scope:** Port four flows and leave reusable helpers. The fixture photo button exists only in
  development builds (`garment-capture-modal.tsx`, `silhouette-editor.tsx`), so the standalone app
  needs the real picker. If the picker cannot be driven on one platform, show the existing fixture
  button only when `extra.isolatedNativeBuild` is true, and prove it is absent from the production
  bundle.
- **Owned files:** `mobilewright/support/os/**`; `mobilewright/tests/location/**`;
  `mobilewright/tests/links/deep-link-handling.spec.ts`;
  `mobilewright/tests/wardrobe/garment-capture-flow.spec.ts`; the two components above only if the
  fallback is needed.
- **Risk:** The system picker differs by OS version. The driver has no permission grant call, so
  the helper uses `adb` and `simctl`. Expo Go's extra permission prompts disappear in a standalone
  app, so those optional steps are dropped by design.
- **CI proof:** Each spec 10 of 10 on Android, with the four negative runs. A local iOS pass per
  spec.

Acceptance criteria:

1. Given location access denied and then granted, when `location-use-my-location` runs, then the
   denial message, the kept search field, the Chicago result, the saved place and the rounded
   reverse lookup are all checked.
2. Given `location-capture`, when it runs, then the sentinel temperature, climate band, primary
   place and the weather double's search and forecast calls are all checked.
3. Given a known picture placed in the device library, when `garment-capture-flow` runs, then the
   test picks it through the real system picker and checks crop, cleanup, commit and the import
   review of three pieces. The committed image matches the known picture.
4. Given `deep-link-handling`, when the app's own URL scheme opens an owned alert and then an
   invalid link, then the focused alert and the fallback banner appear. One case starts with the
   app closed.
5. Given the in-app browser, when a partner link opens, then the helper reads the partner host
   from the address bar and closes the browser.
6. Negative control: a denied permission where the test expects a grant, a coordinate outside
   Chicago and a different picture each fail at the matching assertion.

### CC-10.5: Mobilewright on iOS in GitHub Actions

**Goal:** Find out early whether hosted iOS is possible.

- **Wave:** 1a. **Learning-path step:** 135.
- **Depends on:** CC-10.1 and CC-10.2.
- **Scope:** Add a manual iOS workflow that reuses the native Supabase build from
  `ios-native-jobs.yml`. Measure memory and boot time. Prove the shared
  fill action, which leaves the keyboard open.
- **Owned files:** new `.github/workflows/mobilewright-ios.yml`; new
  `scripts/ci/mobilewright-ios.mjs` and its test; `mobilewright/support/actions/fill.ts`.
- **Risk:** `ios-shard`, `ios-expo-go` and `ios-story65` never passed a nightly on the latest iOS;
  the workflow blames three cores for running the simulator, Metro, API and database together. The
  standalone app removes Metro. That may still be too little.
- **CI proof:** Links to the five runs, or the recorded failure and the manual-only decision.

Acceptance criteria:

1. Given a manual run on a hosted Mac, when it uses the standalone app with no Metro server, then
   sign-in, sanity and the garment edit pass in five separate runs in a row, retries off.
2. Given the shared fill action, which never calls `keyboard.hide()` because it timed out in the
   driver, when 100 fills run on iOS, then all pass. A flow that needs the keyboard closed closes it
   through the app.
3. Given criterion 1 passes, when the workflow merges, then a nightly job runs the iOS specs.
   Given it fails, then the workflow stays manual only, the plan's iOS rule applies, and the
   reason is recorded.
4. Given any trigger, when workflows are checked, then no Mobilewright macOS job runs on a pull
   request, a push or a merge gate.
5. Given a failed run, when its evidence is read, then the step, screen, element tree and
   simulator log are there and contain no code or address.
6. Negative control: a wrong material in the database and a stopped API each turn the iOS run red
   at the matching step.

### CC-10.6: Debug client, share sheet and image export

**Goal:** Prove the native half before planning on it.

- **Wave:** 1b. **Learning-path step:** 136.
- **Depends on:** CC-10.1 and CC-10.2.
- **Scope:** Build the step API and port `share-card-export`. Run it on the standalone app and on
  the debug client. The nightly sign-in failures all happened on or before the debug client step,
  so that build needs its own proof.
- **Owned files:** `mobilewright/native/{connect,steps,evidence}.ts`;
  `mobilewright/tests/share/share-card-export.spec.ts`; `mobilewright/support/os/share-sheet.ts`.
- **Risk:** Reading other apps' screens differs by platform. iOS share sheet contents may be
  hidden from the driver. Keep the current evidence code in `run-story68-native.mjs` as the final
  check.
- **CI proof:** Manual workflow runs on API 32 and 36, 10 of 10, plus the negative runs.

Acceptance criteria:

1. Given the debug development client and Metro, when Mobilewright opens the app by its
   development link, signs in and opens the tabs, then it passes 20 of 20 on API 36.
2. Given the standalone app, when `share-card-export` runs, then the saved picture in the device
   library matches the approved preview by hash, is one new valid PNG, and the feature cache is
   empty.
3. Given the share sheet, when it opens and is cancelled, then the app shows the cancelled state.
   When a receiver app is chosen, then the bytes it received match the preview.
4. Given a Node script, when it uses Mobilewright as a library, then one device connection serves
   several steps with `adb` work between them. The step API in `mobilewright/native/` replaces
   `maestro(flow)` calls one for one.
5. Given TalkBack is on, when a step reads the screen, then TalkBack keeps focus. If it does not,
   the plan keeps TalkBack journeys free of a live driver session, as today.
6. Negative control: a changed picture byte, a second new picture and a receiver that got nothing
   each fail.

### CC-10.7: Small-phone visual snapshots

**Goal:** Keep the pixel evidence with the same limits.

- **Wave:** 1b. **Learning-path step:** 137.
- **Depends on:** CC-10.1, CC-10.2 and CC-10.3.
- **Scope:** Port the visual flow in its own runner project and AVD. Mobilewright has no snapshot
  matcher, so the spec saves pictures and the existing comparator decides. The app's API address
  is fixed at build time, so the Today fixture proxy listens on the app's API port and forwards to
  the API.
- **Owned files:** `mobilewright/tests/visual/**`; `mobilewright/support/visual/**`;
  `mobilewright/snapshots/shell-visual/**`; `scripts/visual-baselines/compare-native.mjs`;
  `scripts/lib/today-visual-fixtures.mjs`; `scripts/lib/device-appearance-endpoint.mjs`.
- **Risk:** The Expo Go pictures stay with the case study, so both baseline sets exist. Each set
  stays tied to its own runner.
- **CI proof:** Ten runs on at least two runners with no picture over the limit, plus the two
  negative runs.

Acceptance criteria:

1. Given `small_phone` at 360 x 640 dp on API 34, when the visual spec runs, then it takes the
   same twelve pictures and compares them with `scripts/visual-baselines/compare-native.mjs` at
   channel tolerance 16 and at most 1% changed pixels, with the same masks.
2. Given the flow's other checks, when the spec runs, then the hourly ribbon, wear log, saved
   look, both outfit figures, enlarged German text and live theme change are all checked.
3. Given new baselines from the standalone app, when they replace the Expo Go ones, then a
   reviewer who did not make them opens all twelve and lists each difference from the old picture.
4. Given a passing or failing run, when it ends, then theme, text size, status bar and locale are
   back to normal.
5. Negative control: a 24 px shift of one element and a wrong theme each fail the comparison.

### CC-10.8: Sharded Mobilewright lane

**Goal:** Build the lane that will carry the gate.

- **Wave:** 1b. **Learning-path step:** 138.
- **Depends on:** CC-10.1 and CC-10.2.
- **Scope:** Start with six device shards and one visual shard. Guest and member tests share
  shards, because the app no longer has one bundle per auth mode. Keep the workflow's path filter
  until CC-10.15 makes it a lane for app changes.
- **Owned files:** `.github/workflows/mobilewright.yml`; `mobilewright/ci.sh`; new
  `scripts/ci/mobilewright-plan.mjs` and `scripts/ci/mobilewright-lane.mjs` with their test;
  `.github/actions/mobile-e2e-report/`, which keeps the summary of a manual Maestro run.
- **Risk:** The plain runner route is read from source and unproven. If it fails, ask upstream for
  the flag and pin a small patch. Native `--shard` is the last fallback and needs an owner
  exception to the sharding rule.
- **CI proof:** One pull request run, one full manual run and one deliberately broken run of the
  finish job.

Acceptance criteria:

1. Given the runner, when shards start, then they use `playwright-smart-parallelization` with
   unquoted `$PSP_ARGS`, `history-key: mobilewright-android` and `working-directory:
mobilewright`, and the finish job reports that every test ran exactly once.
2. Given Mobilewright's own command rejects `--add-reporter`, when CI runs, then it calls
   `playwright test -c mobilewright.config.ts` from the pinned package, and a test proves that
   device allocation, fixtures, reports and exit codes match the Mobilewright command.
3. Given a pull request that adds or changes specs, when CI runs, then a burn-in job picks them with
   `runBurnIn` from `@seontechnologies/playwright-utils`, as the web suite does, and runs each five
   times on fresh emulators with retries off. A change to shared Mobilewright files runs the whole
   suite once. A planted spec that fails one time in three turns the burn-in red.
4. Given main, when the nightly runs, then the whole suite runs once, plus one build from scratch.
   A manual run accepts a spec filter and a repeat count.
5. Given a finished run, when the report is posted, then it names each failing test, step and
   reason. The visual project runs as its own shard. No job may run longer than 20 minutes.
6. Given the shard count, when ten nightly runs exist, then p95 of the slowest shard is at most 17
   minutes, or the count changes.
7. Negative control: a missing shard record, a duplicated test, an empty list and a failed upload
   each turn the finish job red.

### CC-10.9: Navigation, Today and localization specs

**Goal:** Move the read-mostly flows.

- **Wave:** 2a. **Learning-path step:** 139.
- **Depends on:** CC-10.3, CC-10.4 and CC-10.8.
- **Scope:** Eight flows. `sanity` already runs from CC-10.1 and gets its parity list here.
- **Owned files:** `mobilewright/tests/navigation/**`; `mobilewright/tests/today/**`;
  `mobilewright/tests/links/widget-deep-link.spec.ts`;
  `mobilewright/screens/{tabs,today,profile}.ts`.
- **Risk:** `analytics` needs the diagnostics flag from CC-10.2. The old flows retry swallowed
  taps; the new ones must pass without that.
- **CI proof:** Every new spec 10 of 10 across two runners, retries off, and the negative runs.

Acceptance criteria:

1. Given the eight flows, when they are ported, then `sanity`, `hero-experience`,
   `chip-navigation-bottom-nav`, `five-tab-navigation`, `accessibility-hardening`, `analytics`,
   `localization` and `widget-deep-link` each have one spec and a checked list of old and new
   assertions.
2. Given tab order, when `five-tab-navigation` runs, then it compares measured positions, and
   selected states match the old flow.
3. Given Turkish, when `localization` runs, then the same Turkish labels are checked and the
   member's language is English again afterwards.
4. Given widget links, when they open through the app's own scheme, then morning and evening are
   selected in turn, including one start from a closed app.
5. Negative control: a swapped tab order and a missing Turkish label each fail at the matching
   assertion.

### CC-10.10: Closet and onboarding specs

**Goal:** Move the closet journeys.

- **Wave:** 2a. **Learning-path step:** 140.
- **Depends on:** CC-10.3, CC-10.4 and CC-10.8.
- **Scope:** Six flows. Each test owns its garments, so restoring Cotton is a product check only.
- **Owned files:** `mobilewright/tests/wardrobe/**` except the capture spec owned by CC-10.4;
  `mobilewright/tests/onboarding/**`; `mobilewright/screens/{closet,garment,onboarding}.ts`.
- **Risk:** Smart tagging waits on a worker. Poll the server state and keep the 30 s limit.
- **CI proof:** Every new spec 10 of 10 across two runners, retries off, and the negative runs.

Acceptance criteria:

1. Given the six flows, when they are ported, then `garment-detail-tag-edit-flow`,
   `garment-delete-flow`, `garment-smart-tagging-flow`, `wardrobe-onboarding-flow`,
   `wardrobe-onboarding-localization-flow` and `wardrobe-onboarding-my-form-flow` each have one
   spec and a checked assertion list.
2. Given a deleted garment, when Undo and then a second delete run, then the server state is
   polled until the garment is gone.
3. Given smart tagging, when the app restarts, then the exact garment the test created is found by
   its id. The old flow accepted any garment.
4. Given My Form, when the picture is chosen through the system picker, then the ready state,
   removal and sliders are checked.
5. Given onboarding, when camera and photo access are granted, then the whole setup finishes and
   the menu says it is done.
6. Negative control: a tag edit that is not saved and a delete the server ignores each fail at the
   matching assertion.

### CC-10.11: Capsules and Style my closet specs

**Goal:** Move the flows that build looks.

- **Wave:** 2c. **Learning-path step:** 141.
- **Depends on:** CC-10.3, CC-10.4 and CC-10.8.
- **Scope:** Four flows, all of which type text or scroll long lists.
- **Owned files:** `mobilewright/tests/capsules/**`; `mobilewright/tests/looks/**`;
  `mobilewright/screens/{capsules,style-closet}.ts`.
- **Risk:** The old create flow has many repair loops for typing and scrolling. A failure here can
  be a real app problem; investigate before adding a wait.
- **CI proof:** Every new spec 10 of 10 across two runners, retries off, and the negative runs.

Acceptance criteria:

1. Given the four flows, when they are ported, then `garment-capsule-create-flow`,
   `garment-capsule-repair-flow`, `garment-capsule-localization-flow` and `style-my-closet` each
   have one spec and a checked assertion list.
2. Given two chosen garments, when they are reordered and saved, then the exact name, count and
   order are checked in the app and in the database.
3. Given the seeded broken capsule, when it is repaired, then the repair message is required. The
   old flow treated it as optional.
4. Given a plain request in Style my closet, when the look is saved and opened, then it contains
   the garment the test created and names its source.
5. Negative control: a saved capsule in the wrong order and a look without the new garment each
   fail.

### CC-10.12: Community post specs

**Goal:** Move the keyboard-heavy Community flows.

- **Wave:** 2c. **Learning-path step:** 142.
- **Depends on:** CC-10.3, CC-10.4 and CC-10.8.
- **Scope:** Four flows. Android only for face cover, as today.
- **Owned files:** `mobilewright/tests/community/**`; `mobilewright/screens/community.ts`.
- **Risk:** `fill()` replaces text through accessibility on Android. The append action from
  CC-10.1 must keep the partial counters. Face cover changes behavior in a standalone app, so it
  needs the independent review.
- **CI proof:** Every new spec 10 of 10 across two runners, retries off, and the negative runs.

Acceptance criteria:

1. Given the four flows, when they are ported, then `community-feed`, `community-comments`,
   `community-reactions` and `community-share-card-face-cover` each have one spec and a checked
   assertion list.
2. Given text fields, when text is added in parts, then the counters are checked after each part,
   with the keyboard proven open.
3. Given a reaction, when it is added, changed, reloaded and removed, then all four counts are
   checked each time and end where they started.
4. Given the face-cover flow, when it runs on the standalone Android app, then both faces are
   covered and the edited native image can be shared. The old check that sharing is unavailable in
   Expo Go is retired under owner decision 2.
5. Given shared community rows, when the test fails halfway, then the seeded post, comments and
   counts are restored.
6. Negative control: a wrong count after reload and an uncovered face each fail.

### CC-10.13: Spotlight, sponsor and shopping specs

**Goal:** Move the commercial and Spotlight flows.

- **Wave:** 2c. **Learning-path step:** 143.
- **Depends on:** CC-10.3, CC-10.4 and CC-10.8.
- **Scope:** Four flows, including the slowest one today (`commerce-affiliate`, 297 s).
- **Owned files:** `mobilewright/tests/spotlight/**`; `mobilewright/tests/commerce/**`;
  `mobilewright/screens/{spotlight,shop}.ts`.
- **Risk:** `commerce-affiliate` clears app data three times, so it signs in again each time.
  Chrome's first-run screens vary by image.
- **CI proof:** Every new spec 10 of 10 across two runners, retries off, and the negative runs.

Acceptance criteria:

1. Given the four flows, when they are ported, then `community-spotlight`,
   `community-sponsored-highlights`, `home-spotlight-teaser` and `commerce-affiliate` each have
   one spec and a checked assertion list.
2. Given a disclosure and its button, when both show, then measured positions prove the disclosure
   comes first.
3. Given a partner link, when it opens, then the browser shows the partner host and the app
   returns with no error.
4. Given the shopping opt-out, when the app restarts with its cache and again with cleared data,
   then the offer is hidden both times, and it returns after opting in.
5. Given the teaser, when the member returns by tab and by Android back, then one focus request is
   recorded each time.
6. Negative control: a missing disclosure and an offer shown after opt-out each fail.

### CC-10.14: Premium specs

**Goal:** Move seven small flows with strong server checks.

- **Wave:** 2c. **Learning-path step:** 144.
- **Depends on:** CC-10.3, CC-10.4 and CC-10.8.
- **Scope:** Seven flows. Entitlement hooks come from the shared state module.
- **Owned files:** `mobilewright/tests/premium/**`; `mobilewright/screens/premium.ts`.
- **Risk:** Expo Go lacks the purchases module and a standalone app has it, so the same message
  now has a different cause.
- **CI proof:** Every new spec 10 of 10 across two runners, retries off, and the negative runs.

Acceptance criteria:

1. Given the seven flows, when they are ported, then `premium-planner`, `premium-planner-week`,
   `premium-subscription`, `premium-theme-gallery`, `premium-theme-locked`, `palette-advisor` and
   `palette-advisor-entitled` each have one spec and a checked assertion list.
2. Given an entitled member, when the first day is reshuffled, then the database holds seven days
   in a row and only day one changed, once.
3. Given consent for color advice, when it is granted, then the active consent row exists.
4. Given no store key in the test build, when the Premium section opens, then the unavailable
   message shows and no buy or restore button exists. The purchases module loads in a standalone
   app, so the test proves the missing key is the reason.
5. Negative control: an entitlement removed before the test and a missing consent row each fail.

### CC-10.15: Make Mobilewright the pull request gate

**Goal:** Give pull requests a native check again as early as possible.

- **Wave:** 1c. **Learning-path step:** 145.
- **Depends on:** CC-10.3 and CC-10.8.
- **Scope:** Turn the CC-10.8 lane into a lane for app changes that runs every accepted spec. The
  required `gate` check already watches every workflow.
- **Owned files:** `.github/workflows/mobilewright.yml`; `scripts/ci/lanes.mjs` and its tests;
  `mobilewright/coverage/**`; `README.md`.
- **Risk:** The gate starts with few specs, so a green gate says little about the flows that are
  still pending. The report lists them.
- **CI proof:** The two planted bugs, the three negative runs and the first gated pull request.

Acceptance criteria:

1. Given the lane from CC-10.8, when a pull request changes `apps/mobile`, `apps/api`, Supabase or
   shared files, then every accepted spec runs and a failure turns the required `gate` check red.
2. Given a spec, when it joins the gate, then it has its checked assertion list, its negative
   control and 10 of 10 on fresh emulators with no other test tool beside it. A spec without that
   record fails the coverage check.
3. Given a root flow that is not ported, when the coverage check runs, then the flow is listed as
   pending with the story that brings it. Later port stories add their specs without editing the
   lane.
4. Given gated runs, when time is measured, then each job ends within 20 minutes, p95 of each job
   is at most 17 minutes and the job minutes of a full run are recorded.
5. Given two planted product bugs, one in sign-in and one in saving, when the gate runs, then it
   turns red at the matching assertion. The port stories do the same for navigation (CC-10.9) and
   entitlement (CC-10.14).
6. Negative control: a skipped lane on an app change, a missing shard and a spec outside the
   coverage list each turn the gate red.

### CC-10.16: Shared native sign-in

**Goal:** Fix the weakest nightly step first and separate the other native stories.

- **Wave:** 2a. **Learning-path step:** 146.
- **Depends on:** CC-10.3, CC-10.5 and CC-10.6.
- **Scope:** Replace `maestro/story65/{open-app,set-locale,signin-*,open-*}` and
  `maestro/account-deletion` for all callers. Keep each runner's evidence code.
- **Owned files:** `scripts/run-story68-native.mjs`; `scripts/lib/native-account-deletion.mjs`;
  `mobilewright/native/shared/**`; `mobilewright/native/account-deletion/**`; all nightly
  workflows: `android-native.yml`, `ios-native-jobs.yml`, `pr-share-card-native.yml`,
  `story65-acceptance.yml`.
- **Risk:** This story touches every nightly lane, so no other native story is open beside it.
  Workflow reader tests must all run before the push.
- **CI proof:** One manual run of each touched workflow. The iOS half follows the CC-10.5 rule.

Acceptance criteria:

1. Given a native journey, when it opens the app, sets the language or signs in, then it calls the
   shared Mobilewright steps, on the debug client and on the Release build.
2. Given a native job that was made manual when Maestro left automatic CI, when its journey runs on
   Mobilewright, then the job installs only Mobilewright. The story that moves the journey turns the
   nightly schedule of that job back on after three green manual runs in a row.
3. Given account deletion, when it runs on Android and iOS, then request, code, confirm, receipt
   and signed-out Home are checked, and the database shows the deletion request.
4. Given `signin-request` lost its driver in three recorded nightlies, when the new sign-in runs
   100 times on the API 36 debug client, then at most one fails and each failure has a cause.
5. Given the account deletion journey, when three manual runs in a row pass, then it has a nightly
   job of its own that does not wait for the live font job.
6. Negative control: a wrong code and a stopped auth proxy each fail at the code step.

### CC-10.17: Share card native journeys

**Goal:** Move the largest native lane.

- **Wave:** 3. **Learning-path step:** 147.
- **Depends on:** CC-10.16.
- **Scope:** About 45 step files in `maestro/story68`, used by the matrix, proof and share-sheet
  commands.
- **Owned files:** `scripts/run-story68-native.mjs` after CC-10.16;
  `scripts/ci/share-card-android*.sh`; `scripts/lib/story6{8,9}-*.mjs`;
  `mobilewright/native/share-card/**`;
  its own jobs in the native workflows.
- **Risk:** Several cases depend on exact timing (held requests, rapid taps). Keep the API hold
  and tap controls; change only the driver.
- **CI proof:** Three green manual runs of `pr-share-card-native.yml` and the negative runs.

Acceptance criteria:

1. Given the `maestro/story68` cases, when they move, then a table lists every suite, API level
   and case with its new step, including permission, cancel, failure, retry, watermark, face
   cover, large text and background cases.
2. Given Android API 32 and 36, when the lanes run, then every original picture, hash, cache and
   receiver check still runs on the same evidence.
3. Given the iOS suites, when they are ported, then they pass on a local simulator, and in CI only
   as the CC-10.5 rule allows.
4. Given the Expo Go journey, when owner decision 2 stands, then its two flows are retired with
   their job.
5. Given three manual runs in a row pass, when the story merges, then the Android lanes run nightly
   again on Mobilewright.
6. Negative control: a changed picture, a lost permission message and a late success message each
   fail.

### CC-10.18: Notification and TalkBack journeys

**Goal:** Move journeys that use the notification shade and accessibility services.

- **Wave:** 3. **Learning-path step:** 148.
- **Depends on:** CC-10.16.
- **Scope:** `run-story65-native.mjs`, `run-story67-talkback.mjs` and their step files.
- **Owned files:** `scripts/run-story65-native.mjs`; `scripts/run-story67-talkback.mjs`;
  `scripts/ci/story65-*`; `mobilewright/native/{notifications,talkback}/**`;
  its own jobs in the native workflows.
- **Risk:** A live driver session can switch TalkBack off. Mobilewright 1.6.0 says it keeps
  TalkBack running; CC-10.6 checks that. The fallback is the current rule: no driver session while
  TalkBack is on.
- **CI proof:** Three green manual runs of `story65-acceptance.yml`. TalkBack evidence is local,
  as today.

Acceptance criteria:

1. Given the `maestro/story65` journeys, when they move, then permission, warm, background and
   closed-app taps, session restore, sign-out and account switch are each checked on Android.
2. Given iOS notification taps, when they are ported, then they pass on a local simulator, and in
   CI only as the CC-10.5 rule allows.
3. Given the `maestro/story67` TalkBack journey, when TalkBack is on, then focus lands on the
   teaser and the recorded accessibility events match the old evidence.
4. Given three manual runs in a row pass, when the story merges, then the Android notification job
   runs nightly again on Mobilewright.
5. Negative control: a notification for another member and a lost focus request each fail.

### CC-10.19: Google sign-in, timeout and compatibility journeys

**Goal:** Move three small lanes.

- **Wave:** 3. **Learning-path step:** 149.
- **Depends on:** CC-10.16.
- **Scope:** `maestro/google-sign-in`, `maestro/network-timeout` and `maestro/ios-compat`.
- **Owned files:** `scripts/run-google-native.mjs`; `scripts/lib/google-native-flows.mjs`;
  `scripts/ci/android-{google-sign-in,network-timeout}.sh`; `scripts/ci/ios-compat.mjs`;
  `mobilewright/native/{google,timeout,ios-compat}/**`;
  its own jobs in the native workflows.
- **Risk:** Chrome's first-run and account screens change. The debug client is still required for
  the timeout lane, because the tarpit address reaches the app through Metro.
- **CI proof:** Three green manual runs of the two Android jobs. iOS follows the CC-10.5 rule.

Acceptance criteria:

1. Given the eleven Google journeys, when they move, then new, existing, teen, under-13, cancel,
   relaunch, Android back, off-switch and preview conversion cases each keep their database
   checks.
2. Given an API that never answers, when Home loads, then the 15 s limit ends the request and
   Retry waits again. Timing is measured by the test clock.
3. Given iOS compatibility, when the first screen check runs, then it accepts only the screens
   listed today.
4. Given these lanes used a development token, when they move, then the timeout lane signs in for
   real before the network is held.
5. Given three manual runs in a row pass, when the story merges, then the two Android jobs run
   nightly again on Mobilewright.
6. Negative control: an answered request, a wrong age result and a cancelled chooser that signs in
   each fail.

### CC-10.20: Live font and memory journeys

**Goal:** Move the measuring journeys without changing what they measure.

- **Wave:** 2b. **Learning-path step:** 150.
- **Depends on:** CC-10.16.
- **Scope:** `maestro/live-font`, `maestro/memory` and their runners.
- **Owned files:** `scripts/run-live-font-proof.mjs`; `scripts/lib/live-font-*.mjs`;
  `scripts/ci/{android,ios}-live-font-legs.mjs`; `scripts/lib/story68-release-live-font*.mjs`;
  `scripts/run-memory-journey.mjs`; `scripts/lib/mobile-memory.mjs`;
  `mobilewright/native/{live-font,memory}/**`;
  its own jobs in the native workflows.
- **Risk:** A live driver session can change timing or memory. Old numbers were taken with Maestro,
  so they are not comparable with new ones. The memory check ran inside the upgrade job, which stays
  manual until CC-10.21, so it needs a job of its own.
- **CI proof:** Three green manual runs of `android-live-font`, two paired memory runs, and iOS
  under the CC-10.5 rule.

Acceptance criteria:

1. Given the live font proof, when it moves, then all eight Android legs and the iOS legs keep
   their screens, mount markers, text clip check and evidence manifest.
2. Given the text clip fixture, when it opens, then the healthy sample passes and the broken
   sample fails, as today.
3. Given the memory journey, when it repeats for 30 minutes, then the samples and limits are the
   same, and driver memory is excluded from the app's numbers.
4. Given the control and candidate builds, when memory is measured, then both use Mobilewright in
   the same run, two paired runs agree within 5%, and the new baseline is recorded with the reason.
5. Given three manual runs in a row pass, when the story merges, then both journeys run nightly
   again. The memory job uploads `android-memory-<attempt>` from `android-native.yml` on main, and
   `scripts/ci/nightly-memory.mjs` reads it and refuses a release over the limit.
6. Negative control: the clipped sample and an app that remounts on a text size change each fail.

### CC-10.21: Test Store and upgrade journeys

**Goal:** Move the money and data-retention lanes last among the journeys.

- **Wave:** 3. **Learning-path step:** 151.
- **Depends on:** CC-10.16.
- **Scope:** `maestro/test-store`, `maestro/upgrade` and their runners.
- **Owned files:** `scripts/run-test-store-journey.mjs`; `scripts/lib/test-store-*.mjs`;
  `scripts/run-upgrade-journey.mjs`; `scripts/lib/upgrade-retention.mjs`;
  `scripts/ci/{android,ios}-test-store-legs.mjs`; `mobilewright/native/{test-store,upgrade}/**`;
  its own jobs in the native workflows.
- **Risk:** These jobs run for one to six hours, so each retry is expensive. Run one leg first,
  then all.
- **CI proof:** Three green manual runs of `android-test-store` and `android-upgrade`; iOS under
  the CC-10.5 rule.

Acceptance criteria:

1. Given the Test Store legs, when they move, then success, webhook, cancel, failure, unsynced,
   restore and rejected restore keep their server checks.
2. Given the upgrade legs, when they move, then session, language, theme, cached outfit and links
   survive the install over the older app.
3. Given an older app version, when the driver opens it, then every step the old app needs still
   works on that version.
4. Given the store keys, when evidence is uploaded, then the scan proves no key is present.
5. Given three manual runs in a row pass, when the story merges, then the Android jobs run nightly
   again on Mobilewright.
6. Negative control: a purchase without a webhook and an upgrade that loses the session each fail.

### CC-10.22: Close the Maestro case study

**Goal:** One tool runs. The old one stays readable and costs nothing.

- **Wave:** 4. **Learning-path step:** 152.
- **Depends on:** CC-10.7 and CC-10.9 to CC-10.21.
- **Scope:** Keep `maestro/` and its runners with a short note. Remove what still costs CI
  time: caches, install steps in automatic jobs and unit tests that only guard Maestro runners. Update README,
  architecture, deployment guide and the flow inventory.
- **Owned files:** `maestro/README.md`; Maestro jobs in all workflows; Maestro-only policy tests;
  `apps/mobile/src/lib/{mobile-auth,native-session,e2e-logbox}.ts`; `package.json` commands.
- **Risk:** A forgotten caller in a rare lane. Run every manual workflow once before the merge.
- **CI proof:** All pull request lanes, plus one manual run of each native workflow.

Acceptance criteria:

1. Given all 41 root flows and every native journey, when the coverage check runs, then each is
   replaced or retained with a reason, and none is pending.
2. Given a search of the workflows, when this story lands, then no job that starts by itself
   installs or runs Maestro, and no cache or scheduled download serves it.
3. Given `maestro/` and its runners, when a reader opens them, then a short note says they are kept
   as a case study, that nothing runs them, which spec replaced each flow and which commit last ran
   them in CI.
4. Given unit tests that cover only Maestro runners, when CI runs, then they no longer cost time
   there. Modules that Mobilewright uses keep their tests under a neutral name.
5. Given the development token, when no live test needs it, then `EXPO_PUBLIC_E2E_ACCESS_TOKEN*`
   and the two fixture photo buttons leave the app, unless CC-10.4 kept a button for isolated
   builds. The case study note says the old flows need that commit's app.
6. Negative control: the coverage check fails when one replaced spec is deleted, and the workflow
   check fails when an automatic job calls a Maestro runner.

## 11. Risks

Score is probability times impact, each from 1 to 3.

| Risk                                                                         | Score | Answer                                                          | Owner story  |
| ---------------------------------------------------------------------------- | ----: | --------------------------------------------------------------- | ------------ |
| Hosted Macs cannot carry the iOS suite                                       |     9 | Early proof, manual-only rule, Android goes on                  | 10.5         |
| Every member test depends on sign-in, so a rare failure hits the whole suite |     6 | 300-run proof, one session per shard as the way out             | 10.3         |
| The system photo picker cannot be driven reliably                            |     6 | Fixture button in isolated builds, proven absent in production  | 10.4         |
| A weaker assertion slips in during a port                                    |     6 | Assertion list per spec, planted bug, independent review        | every port   |
| Repacking the app fails or hides a native change                             |     6 | Nightly full build, commit check, slower finished-app cache     | 10.2         |
| Native code changes wait about 31 minutes for device results                 |     4 | Rare, and each job stays under 20 minutes                       | 10.2, 10.15  |
| Smart sharding does not work with this runner                                |     4 | Exactly-once proof, upstream fix                                | 10.8         |
| The driver is young and changes weekly                                       |     4 | Exact pins, no upgrade while ports are open                     | 10.1         |
| Behavior differs outside Expo Go                                             |     4 | Face cover and Premium reviewed as changed cases                | 10.12, 10.14 |
| Parallel stories edit shared files                                           |     4 | File lists, coordinator owns the tracker, reserved step numbers | coordinator  |
| Journeys have no automatic check until their story lands                     |     6 | Gate early, 10.20 early, gap table in section 7                 | coordinator  |

## 12. Owner decisions

Work goes on with the default until the owner says otherwise.

1. **iOS if the hosted proof fails.** Default: iOS tests stay manual and run on the Mac before a
   release. No failing job is scheduled. This matches today's coverage for the generic flows.
2. **Expo Go.** Default: stop testing the app inside Expo Go. Members never use it. This retires the "sharing unavailable" check in the face-cover flow and the manual
   `ios-expo-go` job.
3. **Slow feedback for native code changes.** Default: accept about 31 minutes on pull requests that
   change native code, because each job stays under 20 minutes. All other pull requests use the
   cached shell.

## 13. Link to the original spec

| Original item                    | Stories                                                                            |
| -------------------------------- | ---------------------------------------------------------------------------------- |
| MW-01 to MW-06                   | Done in the pilot. The open points moved to CC-10.2, CC-10.3, CC-10.5 and CC-10.6. |
| MW-07 generic flows              | CC-10.1, CC-10.3, CC-10.4, CC-10.8 to CC-10.14                                     |
| MW-08 pictures and native parity | CC-10.6, CC-10.7, CC-10.16 to CC-10.21                                             |
| MW-09 shadow and switch          | CC-10.15. The owner dropped the shadow run on 2026-12-29.                          |
| MW-10 cleanup                    | CC-10.22                                                                           |

The TEA knowledge update from MW-10 belongs to another repository and is outside this epic.

## 14. Not verified

- Nothing in section 3 was run for this plan. No test, emulator, simulator or CI job was started.
- The direct Playwright runner route was read in the installed source and has not run.
- `@expo/repack-app` 0.11.0 exists on npm. Its support for Expo SDK 58 was not checked.
- The size of a Release app and the time to reuse a shell are assumptions until CC-10.2.
- The 0.30 speed ratio is an assumption. Only two journeys were measured.
- Android runtime behavior of the photo picker on the API 34 image was not checked.
