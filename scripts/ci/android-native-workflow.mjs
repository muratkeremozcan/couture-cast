// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
//
// Story 6.15 (Antigravity r6 P3, TEA ruling): the rules android-native.yml keeps, never on a pull
// request or a merge. android-release-builds runs nightly and by manual dispatch. Every other job
// drives Maestro and runs by manual dispatch only (owner, 2026-12-29):
//
//   android-release-builds    one Gradle run builds the release AAB with every shipped ABI and
//                             the minifiedDebuggable APK through the Worklets staging (Release,
//                             all four ABIs, staged and passed to Gradle explicitly);
//                             android-release-abis.mjs reads the AAB and
//                             minified-debuggable-evidence.mjs the APK, and either failing fails
//                             the job. The Worklets staging suite runs here too, its one
//                             automatic run.
//   android-network-timeout   the debug development client on an emulator runs
//                             maestro/network-timeout/dev-client-timeout.yaml against
//                             scripts/lib/network-tarpit.mjs through
//                             scripts/ci/android-network-timeout.sh.
//   android-google-sign-in    Story 6.17 M lane: the isolated Story 6.5 debug client on an
//                             emulator runs maestro/google-sign-in/ through
//                             scripts/ci/android-google-sign-in.sh and
//                             scripts/run-google-native.mjs, against local Supabase (Mailpit
//                             kept) and the job's own Redis.
//
// Each rule checks that a control is present, eligible to run and able to fail its job, and that
// the evidence uploads for a short time without a secret in reach.
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { parse } from 'yaml'
import {
  LIVE_FONT_BUILDS,
  LIVE_FONT_PROOF_ROOT,
  LIVE_FONT_SCREENS,
  proofDir,
} from './android-live-font-legs.mjs'
import {
  TEST_STORE_JOB,
  UPGRADE_JOB,
  attemptProblems,
  fullHistoryProblems,
  hostEvidenceProblems,
  secretProblems,
  testStoreProblems,
  upgradeProblems,
} from './android-upgrade-workflow.mjs'
import {
  disabledCondition,
  executedLines,
  neutralizedRun,
  requiredLineProblems,
} from './ios-native-workflow.mjs'

export const WORKFLOW = '.github/workflows/android-native.yml'
export const NETWORK_SCRIPT = 'scripts/ci/android-network-timeout.sh'
export const RELEASE_JOB = 'android-release-builds'
export const NETWORK_JOB = 'android-network-timeout'
export const GOOGLE_JOB = 'android-google-sign-in'
export const GOOGLE_SCRIPT = 'scripts/ci/android-google-sign-in.sh'
export const LIVE_FONT_JOB = 'android-live-font'
export const LIMITS = {
  [RELEASE_JOB]: 120,
  [NETWORK_JOB]: 60,
  [GOOGLE_JOB]: 75,
  [LIVE_FONT_JOB]: 150,
  [TEST_STORE_JOB]: 120,
  // Story 6.15c T11 and review L3: the upgrade journey and then the Release memory run; the job
  // limit covers the sum of its step limits (273 minutes) with room for the uncapped setup.
  [UPGRADE_JOB]: 360,
}
export { TEST_STORE_JOB, UPGRADE_JOB }
export const JOBS = [
  RELEASE_JOB,
  NETWORK_JOB,
  GOOGLE_JOB,
  LIVE_FONT_JOB,
  TEST_STORE_JOB,
  UPGRADE_JOB,
]
/** The jobs that drive Maestro start by hand only (owner, 2026-12-29). */
export const DISPATCH_ONLY = "github.event_name == 'workflow_dispatch'"
const NIGHTLY = /^([0-5]?\d) ([01]?\d|2[0-3]) \* \* \*$/
const HOSTED_JOB_LIMIT = 360
const BUILT = "${{ !cancelled() && steps.android_build.outcome == 'success' }}"

// TEA, 2026-11-13: every build goes through the Worklets staging. The device run hit Reanimated's
// legacy libworklets.so race on the Debug x86_64 client and on `:app:bundleRelease`
// (buildCMakeRelWithDebInfo[arm64-v8a][reanimated]). The release run stages the four ABIs the AAB
// ships, in the template's order, and passes the same list to Gradle; minifiedDebuggable links each
// library's release variant, so the one Release staging covers it.
export const RELEASE_ABI_LIST = 'armeabi-v7a,arm64-v8a,x86,x86_64'
export const RELEASE_BUILD = `node scripts/ci/worklets-staged-gradle.mjs --project apps/mobile/android --configuration Release --abis ${RELEASE_ABI_LIST} --evidence "$RUNNER_TEMP/android-release-builds/worklets" -- :app:bundleRelease :app:assembleMinifiedDebuggable -PreactNativeArchitectures=${RELEASE_ABI_LIST} --console=plain`
export const CLIENT_BUILD =
  'node scripts/ci/worklets-staged-gradle.mjs --project apps/mobile/android --configuration Debug --abis x86_64 --evidence "$RUNNER_TEMP/android-network-timeout/worklets" -- :app:assembleDebug -PreactNativeArchitectures=x86_64 --console=plain'
export const GOOGLE_CLIENT_BUILD =
  'node scripts/ci/worklets-staged-gradle.mjs --project apps/mobile/android --configuration Debug --abis x86_64 --evidence "$RUNNER_TEMP/android-google-sign-in/worklets" -- :app:assembleDebug -PreactNativeArchitectures=x86_64 --console=plain'
export const MINIFIED_EVIDENCE =
  'node scripts/lib/minified-debuggable-evidence.mjs --android apps/mobile/android | tee "$RUNNER_TEMP/android-release-builds/minified-debuggable.json"'
export const R8_REFLECTION_EVIDENCE =
  'node scripts/ci/sdk58-r8-reflection.mjs apps/mobile/android/app/build/outputs/bundle/release/app-release.aab apps/mobile/android/app/build/outputs/apk/minifiedDebuggable/app-minifiedDebuggable.apk | tee "$RUNNER_TEMP/android-release-builds/work-database-r8.json"'
export const RELEASE_ABIS =
  'node scripts/ci/android-release-abis.mjs apps/mobile/android/app/build/outputs/bundle/release/app-release.aab | tee "$RUNNER_TEMP/android-release-builds/release-abis.txt"'
export const WORKLETS_SUITE = 'node scripts/ci/node-test-gate.mjs worklets-staging'
export const PREBUILD = 'npx expo prebuild --platform android --no-install'
// The build's daemons idle through the emulator step otherwise: about 5.5 GB of 16 GB in diag
// run 44008046979, beside the runner the Google sign-in job lost in run 43964196075.
export const STOP_DAEMONS = 'bash scripts/ci/stop-gradle-daemons.sh apps/mobile/android'
export const NETWORK_RUN = `bash ${NETWORK_SCRIPT}`
export const NETWORK_EVIDENCE = '${{ runner.temp }}/android-network-timeout'
export const GOOGLE_RUN = `bash ${GOOGLE_SCRIPT}`
export const GOOGLE_EVIDENCE = '${{ runner.temp }}/android-google-sign-in'
/** The isolated client and the local origins app.config.ts requires for it (D10). */
export const GOOGLE_PREBUILD_ENV = {
  CI: '1',
  EXPO_NO_GIT_STATUS: '1',
  STORY65_NATIVE_TEST_BUILD: '1',
  EXPO_PUBLIC_API_BASE_URL: 'http://127.0.0.1:4079',
  EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
}
export const GOOGLE_LINES = [
  'set -euo pipefail',
  'apk=apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk',
  'node scripts/run-google-native.mjs --apk "$apk" --device "$ANDROID_SERIAL" --evidence "$evidence"',
]
export const ARTIFACTS = {
  [RELEASE_JOB]: {
    name: RELEASE_JOB,
    path: '${{ runner.temp }}/android-release-builds/',
    'retention-days': 7,
    'if-no-files-found': 'error',
  },
  [NETWORK_JOB]: {
    name: NETWORK_JOB,
    path: `${NETWORK_EVIDENCE}/`,
    'retention-days': 7,
    'if-no-files-found': 'error',
  },
  [GOOGLE_JOB]: {
    name: GOOGLE_JOB,
    path: `${GOOGLE_EVIDENCE}/`,
    'retention-days': 7,
    'if-no-files-found': 'error',
  },
}
// The run steps of the flow's own header, in the one strict shell the emulator action starts.
// The tarpit and Metro run in the background; the lines after them prove both are up.
export const NETWORK_SERVICES = [
  'node scripts/lib/network-tarpit.mjs --port 4010 > "$evidence/tarpit.log" 2>&1 &',
  // Placeholder Supabase public env: without it the app's Supabase client throws before Home's
  // request leaves the app (device run, 2026-11-13). A placeholder member token in member mode:
  // Story 6.16 sends Home's ritual request only for a member, and a signed-out bundle never met
  // the timeout (runs 43862298410 and 43964196075).
  '(cd apps/mobile && CI=1 EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:4010 EXPO_PUBLIC_SUPABASE_URL=http://10.0.2.2:4011 EXPO_PUBLIC_SUPABASE_ANON_KEY=network-timeout-placeholder EXPO_PUBLIC_E2E_AUTH_MODE=member EXPO_PUBLIC_E2E_ACCESS_TOKEN=network-timeout-member-placeholder npx expo start --dev-client --port 8081 > "$evidence/metro.log" 2>&1) &',
]
export const NETWORK_LINES = [
  'set -euo pipefail',
  // Each background service gets its own process group, so cleanup stops what it spawned.
  'set -m',
  "curl -fsS --max-time 5 http://127.0.0.1:8081/status | grep -q 'packager-status:running'",
  'kill -0 "$tarpit"',
  // The bundle the app's manifest names, built before the flow (run 43653227338 built it cold).
  "bundle=$(curl -fsS --max-time 30 -H 'expo-platform: android' -H 'accept: application/expo+json,application/json' http://127.0.0.1:8081/ | node scripts/lib/expo-manifest-bundle-url.mjs http://127.0.0.1:8081)",
  'curl -fsS -g --max-time 600 -o /dev/null "$bundle"',
  'adb -s "$ANDROID_SERIAL" install -r "$apk"',
  // disableOnboarding=1 finishes the dev menu onboarding for this launch; without it the
  // onboarding sheet covers the app after it mounts (run 43653227338).
  '"$HOME/.maestro/bin/maestro" --device "$ANDROID_SERIAL" test -e MAESTRO_APP_ID=com.couturecast.app -e \'APP_URL=mobile://expo-development-client/?url=http%3A%2F%2F10.0.2.2%3A8081&disableOnboarding=1\' --test-output-dir "$evidence/maestro" maestro/network-timeout/dev-client-timeout.yaml',
]
export const NETWORK_APK =
  'apk=apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk'

// Story 6.15b AC3 (learning path Step 111): the live font legs. Each leg's proof directory is the
// one android-live-font-legs.mjs writes, so a proposed residual entry names the directory its
// artifact restores.
// Review finding 5: one directory per leg and run, so approved evidence paths never collide.
export const LIVE_FONT_RUN_ID = '${{ github.run_id }}-${{ github.run_attempt }}'
export const LIVE_FONT_PROOF = `${LIVE_FONT_PROOF_ROOT}/android-\${{ matrix.build }}-\${{ matrix.screen }}-${LIVE_FONT_RUN_ID}/proof`
// Review finding 5 (CX-10): the leg's input manifest, written on the clean checkout before the
// install, inside the proof directory the artifact uploads.
export const LIVE_FONT_MANIFEST = [
  'mkdir -p "$LIVE_FONT_PROOF"',
  'node scripts/lib/evidence-manifest.mjs write --leg live-font --out "$LIVE_FONT_PROOF/manifest.json"',
]
export const LIVE_FONT_ENV = {
  PLAYWRIGHT_SKIP_DB_RESET: 'true',
  CC68_HARNESS_DIR: '_bmad-output/test-artifacts/story-6-8/runtime',
  MAESTRO_CLI_NO_ANALYTICS: '1',
  LIVE_FONT_BUILD: '${{ matrix.build }}',
  LIVE_FONT_SCREEN: '${{ matrix.screen }}',
  LIVE_FONT_PROOF,
}
export const LIVE_FONT_LEGS_SCRIPT = 'node scripts/ci/android-live-font-legs.mjs'
export const LIVE_FONT_PREBUILD = `${LIVE_FONT_LEGS_SCRIPT} prebuild`
export const LIVE_FONT_BUILD_RUN = `${LIVE_FONT_LEGS_SCRIPT} build`
export const LIVE_FONT_RUN = `${LIVE_FONT_LEGS_SCRIPT} run`
export const LIVE_FONT_SCAN =
  'node scripts/ci/native-ios-app-secret-scan.mjs "$LIVE_FONT_PROOF" "$CC68_HARNESS_DIR"'
export const LIVE_FONT_RAN = "${{ !cancelled() && steps.live_font.outcome != 'skipped' }}"
export const LIVE_FONT_SCANNED =
  "${{ !cancelled() && steps.live_font_scan.outcome == 'success' }}"
export const LIVE_FONT_ARTIFACTS = {
  proof: {
    name: 'android-live-font-proof-${{ matrix.build }}-${{ matrix.screen }}-${{ github.run_attempt }}',
    path: '${{ env.LIVE_FONT_PROOF }}/',
    'retention-days': 7,
    'if-no-files-found': 'error',
  },
  host: {
    name: 'android-live-font-host-${{ matrix.build }}-${{ matrix.screen }}-${{ github.run_attempt }}',
    path: '_bmad-output/test-artifacts/story-6-8/runtime/public-evidence/',
    'retention-days': 7,
    'if-no-files-found': 'error',
  },
}
export const LIVE_FONT_EMULATOR = {
  'api-level': 36,
  'avd-name': 'cc68-api36',
  target: 'google_apis_playstore',
  arch: 'x86_64',
  profile: 'pixel_6',
  'ram-size': '4096M',
  'disable-animations': true,
  script: LIVE_FONT_RUN,
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const steps = (job) => job?.steps ?? []
const onOf = (workflow) => workflow?.on ?? workflow?.[true]
const indexOf = (job, predicate) => steps(job).findIndex(predicate)
const runs = (command) => (step) => String(step.run ?? '').includes(command)

/** A failed Supabase start's log upload, and nothing else. */
function startLogUpload(step) {
  return (
    step.uses === 'actions/upload-artifact@v4' &&
    step.with?.path === '${{ runner.temp }}/supabase-start/start.log' &&
    step.if === "${{ !cancelled() && steps.supabase.outcome == 'failure' }}"
  )
}

/** Why a workflow step's shell body may not execute each required line or may hide a failure. */
function stepProblems(label, step, condition, required, check) {
  check(
    !!step &&
      step.if === condition &&
      step.shell === undefined &&
      step['continue-on-error'] === undefined &&
      !neutralizedRun(step.run),
    `${label} must exist, run on ${condition ?? 'every earlier success'} and fail its job`
  )
  if (step)
    for (const problem of requiredLineProblems(step.run, required))
      check(false, `${label} ${problem}`)
}

/** Triggers, permissions and the job set. */
function workflowProblems(workflow, check) {
  const on = onOf(workflow)
  check(
    same(Object.keys(on ?? {}).sort(), ['schedule', 'workflow_dispatch']) &&
      (on.workflow_dispatch === null ||
        Object.keys(on.workflow_dispatch ?? {}).length === 0),
    'android-native.yml runs only nightly and on a manual dispatch without inputs, never on a pull request or a merge'
  )
  const crons = [on?.schedule ?? []].flat().map((entry) => entry?.cron)
  check(
    crons.length === 1 && NIGHTLY.test(String(crons[0])),
    'android-native.yml needs one nightly schedule: a fixed minute and hour, every day'
  )
  check(
    same(workflow?.permissions, { contents: 'read' }) &&
      Object.values(workflow?.jobs ?? {}).every((job) => job?.permissions === undefined),
    'android-native.yml: contents: read only, on every job'
  )
  check(
    same(Object.keys(workflow?.jobs ?? {}).sort(), [...JOBS].sort()),
    `android-native.yml holds exactly ${JOBS.join(', ')}`
  )
  // Story 6.15b review finding 7: only android-test-store's four key steps read a secret.
  secretProblems(workflow, check)
}

/** The release builds start on every run; a job that drives Maestro starts by hand only. */
function startProblems(name, job, check) {
  const nightly = name === RELEASE_JOB
  check(
    job?.needs === undefined && job?.if === (nightly ? undefined : DISPATCH_ONLY),
    nightly
      ? `${name}: runs on every nightly and dispatch run, with no condition`
      : `${name}: drives Maestro, so it runs on every manual dispatch and on nothing else`
  )
}

/** Each job: Linux, its fixed limit, no gate, nothing that hides a failure, short evidence. */
function jobProblems(name, job, check) {
  check(job?.['runs-on'] === 'ubuntu-latest', `${name}: ubuntu-latest runner required`)
  const limit = job?.['timeout-minutes']
  check(
    Number.isInteger(limit) && limit > 0 && limit <= HOSTED_JOB_LIMIT,
    `${name}: limit must be a fixed number of minutes within the hosted job limit`
  )
  startProblems(name, job, check)
  check(
    job?.['continue-on-error'] === undefined &&
      steps(job).every((step) => step['continue-on-error'] === undefined),
    `${name}: failures must remain visible`
  )
  for (const step of steps(job))
    check(
      !disabledCondition(step.if),
      `${name}: "${step.name ?? step.id ?? step.uses}" has a condition that disables it`
    )
  check(
    steps(job).every(
      (step) =>
        !Number.isInteger(step['timeout-minutes']) || step['timeout-minutes'] < limit
    ),
    `${name}: every step limit stays inside the job's`
  )
  // The live font legs and the upgrade jobs upload their scanned proof (and the live font legs
  // and android-upgrade their host evidence) under their own rules.
  if ([LIVE_FONT_JOB, TEST_STORE_JOB, UPGRADE_JOB].includes(name)) {
    if (name === TEST_STORE_JOB) prebuildProblems(name, job, check)
    return
  }
  // The one other upload allowed: a failed Supabase start's own log, the step
  // supabase-start-bounds.test.mjs requires after every start.
  const uploads = steps(job).filter(
    (step) =>
      String(step.uses).startsWith('actions/upload-artifact') && !startLogUpload(step)
  )
  check(
    uploads.length === 1 &&
      uploads[0].uses === 'actions/upload-artifact@v4' &&
      uploads[0].if === 'always()' &&
      same(uploads[0].with, ARTIFACTS[name]) &&
      indexOf(job, (step) => step === uploads[0]) === steps(job).length - 1,
    `${name}: upload its evidence once, last, on every outcome, as ${ARTIFACTS[name]?.name}, kept for 7 days, failing when it is missing`
  )
  prebuildProblems(name, job, check)
}

/** The plain prebuild of the app's Android project, from apps/mobile, on every earlier success. */
function prebuildProblems(name, job, check) {
  const prebuild = indexOf(job, (step) => step.run === PREBUILD)
  check(
    prebuild >= 0 &&
      steps(job)[prebuild]['working-directory'] === 'apps/mobile' &&
      steps(job)[prebuild].if === undefined,
    `${name}: generate the Android project with the plain prebuild`
  )
}

/** The release AAB of every ABI and the minifiedDebuggable APK, then both checks. */
function releaseProblems(job, check) {
  const rows = steps(job)
  const build = rows.find((step) => step.id === 'android_build')
  stepProblems(`${RELEASE_JOB}: the build`, build, undefined, [RELEASE_BUILD], check)
  const run = String(build?.run ?? '')
  const staged = [...run.matchAll(/--abis (\S+)/g)].map((match) => match[1])
  const built = [...run.matchAll(/-PreactNativeArchitectures=(\S+)/g)].map(
    (match) => match[1]
  )
  check(
    build?.['working-directory'] === undefined &&
      same(staged, [RELEASE_ABI_LIST]) &&
      same(built, [RELEASE_ABI_LIST]) &&
      Number.isInteger(build?.['timeout-minutes']),
    `${RELEASE_JOB}: build from the repository root through the Worklets staging, staging and building every shipped ABI (${RELEASE_ABI_LIST}), with its own limit`
  )
  const minified = rows.find((step) => step.id === 'minified_debuggable')
  stepProblems(
    `${RELEASE_JOB}: the minifiedDebuggable check`,
    minified,
    BUILT,
    ['set -euo pipefail', MINIFIED_EVIDENCE, R8_REFLECTION_EVIDENCE],
    check
  )
  const abis = rows.find((step) => step.id === 'release_abis')
  stepProblems(
    `${RELEASE_JOB}: the ABI check`,
    abis,
    BUILT,
    ['set -euo pipefail', RELEASE_ABIS],
    check
  )
  const staging = rows.find((step) => step.id === 'worklets_staging')
  stepProblems(
    `${RELEASE_JOB}: the Worklets staging suite`,
    staging,
    "${{ !cancelled() && steps.prebuild.outcome == 'success' }}",
    [WORKLETS_SUITE],
    check
  )
  const order = [
    indexOf(job, (step) => step.run === PREBUILD && step.id === 'prebuild'),
    indexOf(job, (step) => step.id === 'android_build'),
    indexOf(job, (step) => step.id === 'minified_debuggable'),
    indexOf(job, (step) => step.id === 'release_abis'),
    indexOf(job, (step) => step.id === 'worklets_staging'),
  ]
  check(
    order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])),
    `${RELEASE_JOB}: prebuild, build, check the APK and the AAB, then run the Worklets staging suite`
  )
}

/** The development client, Maestro, the emulator and the flow against the tarpit. */
function networkProblems(job, script, check) {
  const rows = steps(job)
  const build = rows.find((step) => step.id === 'client_build')
  stepProblems(
    `${NETWORK_JOB}: the client build`,
    build,
    undefined,
    [CLIENT_BUILD],
    check
  )
  check(
    build?.['working-directory'] === undefined &&
      Number.isInteger(build?.['timeout-minutes']),
    `${NETWORK_JOB}: build the client from the repository root through the Worklets staging, with its own limit`
  )
  const flow = rows.find((step) => step.id === 'network_timeout')
  check(
    flow?.uses === 'reactivecircus/android-emulator-runner@v2' &&
      flow.if === undefined &&
      flow.with?.script === NETWORK_RUN &&
      same(flow.env, { NETWORK_TIMEOUT_EVIDENCE: NETWORK_EVIDENCE }) &&
      Number.isInteger(flow['timeout-minutes']),
    `${NETWORK_JOB}: run ${NETWORK_RUN} on the emulator after every earlier success, with the evidence directory and its own limit`
  )
  const order = [
    indexOf(job, (step) => step.run === PREBUILD),
    indexOf(job, (step) => step.id === 'client_build'),
    indexOf(job, (step) => step.run === STOP_DAEMONS && step.if === undefined),
    indexOf(job, runs('node scripts/maestro-install.mjs')),
    indexOf(job, runs('test -r /dev/kvm && test -w /dev/kvm')),
    indexOf(job, (step) => step.id === 'network_timeout'),
  ]
  check(
    order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])),
    `${NETWORK_JOB}: prebuild, build the client, stop its daemons, install Maestro, enable KVM, then run the flow`
  )
  const lines = executedLines(script)
  check(
    lines[0]?.line === 'set -euo pipefail' &&
      !neutralizedRun(script.replace(/\|\| true/, '')),
    `${NETWORK_SCRIPT}: one strict shell that cannot hide a failure`
  )
  check(
    lines.some(({ line }) => line === NETWORK_APK),
    `${NETWORK_SCRIPT}: install the debug development client`
  )
  for (const service of NETWORK_SERVICES)
    check(
      lines.some(({ line, conditional }) => line === service && !conditional),
      `${NETWORK_SCRIPT} does not start: ${service}`
    )
  for (const problem of requiredLineProblems(script, NETWORK_LINES))
    check(false, `${NETWORK_SCRIPT} ${problem}`)
  // The services stop on exit, by process group; that cleanup is the one place a status may be
  // ignored.
  check(
    (script.match(/\|\| true/g) ?? []).length <= 1 &&
      /kill -- "-\$tarpit" "-\$metro" "\$\{pids\[@\]\}" 2> \/dev\/null \|\| true/.test(
        script
      ) &&
      /descendants "\$metro"/.test(script) &&
      /trap stop_services EXIT/.test(script),
    `${NETWORK_SCRIPT}: stop the tarpit and Metro on exit, and ignore no other status`
  )
}

/**
 * The Google sign-in flows: local Supabase with Mailpit and the job's own Redis, the isolated
 * client, Maestro, the emulator and the runner, in one strict shell.
 */
function googleProblems(job, script, check) {
  const rows = steps(job)
  check(
    job?.env?.REDIS_URL === 'redis://127.0.0.1:6379' &&
      job?.services?.redis?.image === 'redis:7-alpine',
    `${GOOGLE_JOB}: the run's Redis is the job's own service`
  )
  const supabase = rows.find(
    (step) => step.uses === './.github/actions/start-local-supabase'
  )
  check(
    !!supabase &&
      supabase.if === undefined &&
      Number.isInteger(supabase['timeout-minutes']) &&
      !String(supabase.with?.exclude ?? 'mailpit')
        .split(',')
        .includes('mailpit'),
    `${GOOGLE_JOB}: start local Supabase with Mailpit (the cancel flow requests an email code), with its own limit`
  )
  const prebuild = rows.find((step) => step.run === PREBUILD)
  check(
    same(prebuild?.env, GOOGLE_PREBUILD_ENV),
    `${GOOGLE_JOB}: generate the isolated Story 6.5 client (STORY65_NATIVE_TEST_BUILD=1 with local origins)`
  )
  const build = rows.find((step) => step.id === 'google_client_build')
  stepProblems(
    `${GOOGLE_JOB}: the client build`,
    build,
    undefined,
    [GOOGLE_CLIENT_BUILD],
    check
  )
  check(
    build?.['working-directory'] === undefined &&
      Number.isInteger(build?.['timeout-minutes']),
    `${GOOGLE_JOB}: build the client from the repository root through the Worklets staging, with its own limit`
  )
  const flow = rows.find((step) => step.id === 'google_sign_in')
  check(
    flow?.uses === 'reactivecircus/android-emulator-runner@v2' &&
      flow.if === undefined &&
      flow.with?.script === GOOGLE_RUN &&
      same(flow.env, { GOOGLE_NATIVE_EVIDENCE: GOOGLE_EVIDENCE }) &&
      Number.isInteger(flow['timeout-minutes']),
    `${GOOGLE_JOB}: run ${GOOGLE_RUN} on the emulator after every earlier success, with the evidence directory and its own limit`
  )
  const order = [
    indexOf(job, (step) => step === supabase),
    indexOf(job, (step) => step.run === PREBUILD),
    indexOf(job, (step) => step.id === 'google_client_build'),
    indexOf(job, (step) => step.run === STOP_DAEMONS && step.if === undefined),
    indexOf(job, runs('node scripts/maestro-install.mjs')),
    indexOf(job, runs('test -r /dev/kvm && test -w /dev/kvm')),
    indexOf(job, (step) => step.id === 'google_sign_in'),
  ]
  check(
    order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])),
    `${GOOGLE_JOB}: start Supabase, prebuild, build the client, stop its daemons, install Maestro, enable KVM, then run the flows`
  )
  check(
    executedLines(script)[0]?.line === 'set -euo pipefail' && !neutralizedRun(script),
    `${GOOGLE_SCRIPT}: one strict shell that cannot hide a failure`
  )
  for (const problem of requiredLineProblems(script, GOOGLE_LINES))
    check(false, `${GOOGLE_SCRIPT} ${problem}`)
}

/**
 * The live font legs: the build and screen matrix, local Supabase and the Story 6.8 runtime, the
 * leg's probe-linked build before the emulator and its daemons stopped, the proof on an API 36
 * emulator, then the secret scan, and the proof uploaded only once the scan cleared it.
 */
function liveFontProblems(job, check) {
  // CodeRabbit on PR 343: a reviewed volatile residual names the commit its evidence ran on,
  // which the proof accepts only as HEAD or an ancestor of it.
  fullHistoryProblems(
    LIVE_FONT_JOB,
    job,
    check,
    'so a volatile proof can find the earlier commit its evidence ran on'
  )
  attemptProblems(LIVE_FONT_JOB, job, check)
  hostEvidenceProblems(
    LIVE_FONT_JOB,
    job,
    steps(job).find((step) => same(step.with, LIVE_FONT_ARTIFACTS.host)),
    check
  )
  liveFontLegProblems(job, check)
  liveFontManifestProblems(job, check)
  liveFontStepProblems(job, check)
}

/** The input manifest, recorded into the proof directory before the install changes the tree. */
function liveFontManifestProblems(job, check) {
  const manifest = steps(job).find((step) => step.id === 'input_manifest')
  stepProblems(
    `${LIVE_FONT_JOB}: the input manifest`,
    manifest,
    undefined,
    LIVE_FONT_MANIFEST,
    check
  )
  const at = indexOf(job, (step) => step === manifest)
  check(
    at >= 0 &&
      at < indexOf(job, (step) => step.uses === './.github/actions/install') &&
      at < indexOf(job, (step) => step.id === 'live_font'),
    `${LIVE_FONT_JOB}: record the input manifest before the install and the proof`
  )
}

/** One leg per build and screen, each with its own proof directory. */
function liveFontLegProblems(job, check) {
  const matrix = job?.strategy?.matrix
  check(
    job?.strategy?.['fail-fast'] === false &&
      same(Object.keys(matrix ?? {}).sort(), ['build', 'screen']) &&
      same(matrix?.build, LIVE_FONT_BUILDS) &&
      same(matrix?.screen, LIVE_FONT_SCREENS),
    `${LIVE_FONT_JOB}: one leg per build (${LIVE_FONT_BUILDS.join(', ')}) and screen (${LIVE_FONT_SCREENS.join(', ')}), none cancelling another`
  )
  check(
    same(job?.env, LIVE_FONT_ENV) &&
      LIVE_FONT_PROOF.replace('${{ matrix.build }}', 'debug')
        .replace('${{ matrix.screen }}', 'home')
        .replace(LIVE_FONT_RUN_ID, '1-1') ===
        proofDir({ build: 'debug', screen: 'home' }, '1-1'),
    `${LIVE_FONT_JOB}: the leg's build, screen and proof directory (${LIVE_FONT_PROOF}) come from its matrix`
  )
}

/** The leg's steps in order, then the scan, and the proof uploaded only once it is clean. */
function liveFontStepProblems(job, check) {
  const rows = steps(job)
  const supabase = rows.find(
    (step) => step.uses === './.github/actions/start-local-supabase'
  )
  check(
    !!supabase &&
      supabase.if === undefined &&
      Number.isInteger(supabase['timeout-minutes']),
    `${LIVE_FONT_JOB}: start local Supabase with its own limit`
  )
  const runtime = rows.find((step) => step.id === 'runtime')
  stepProblems(
    `${LIVE_FONT_JOB}: the runtime`,
    runtime,
    undefined,
    ['node scripts/e2e-share-card/prepare.mjs', 'node scripts/maestro-install.mjs'],
    check
  )
  stepProblems(
    `${LIVE_FONT_JOB}: the prebuild`,
    rows.find((step) => step.id === 'prebuild'),
    undefined,
    [LIVE_FONT_PREBUILD],
    check
  )
  const build = rows.find((step) => step.id === 'live_font_build')
  stepProblems(
    `${LIVE_FONT_JOB}: the build`,
    build,
    undefined,
    [LIVE_FONT_BUILD_RUN],
    check
  )
  check(
    Number.isInteger(build?.['timeout-minutes']),
    `${LIVE_FONT_JOB}: the build has its own limit`
  )
  const services = rows.find((step) =>
    String(step.run ?? '').includes(
      'node scripts/run-story68-native.mjs metro --platform android'
    )
  )
  check(
    !!services &&
      services.if === undefined &&
      ['scripts/e2e-share-card/auth.mjs', 'run-story68-native.mjs serve'].every((part) =>
        String(services.run).includes(part)
      ),
    `${LIVE_FONT_JOB}: start the owned auth, API and Metro services`
  )
  const flow = rows.find((step) => step.id === 'live_font')
  check(
    flow?.uses === 'reactivecircus/android-emulator-runner@v2' &&
      flow.if === undefined &&
      flow.env === undefined &&
      same(flow.with, LIVE_FONT_EMULATOR) &&
      Number.isInteger(flow['timeout-minutes']),
    `${LIVE_FONT_JOB}: run ${LIVE_FONT_RUN} on an API 36 emulator after every earlier success, with its own limit`
  )
  const order = [
    indexOf(job, (step) => step === supabase),
    indexOf(job, (step) => step === runtime),
    indexOf(job, (step) => step.id === 'prebuild'),
    indexOf(job, (step) => step.id === 'live_font_build'),
    indexOf(job, (step) => step.run === STOP_DAEMONS && step.if === undefined),
    indexOf(job, (step) => step === services),
    indexOf(job, runs('test -r /dev/kvm && test -w /dev/kvm')),
    indexOf(job, (step) => step.id === 'live_font'),
    // CodeRabbit on PR 343: the scan reads what the proof wrote, so it follows the proof.
    indexOf(job, (step) => step.id === 'live_font_scan'),
  ]
  check(
    order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])),
    `${LIVE_FONT_JOB}: start Supabase, prepare the runtime, prebuild, build, stop its daemons, start the services, enable KVM, run the proof, then scan it`
  )
  const scan = rows.find((step) => step.id === 'live_font_scan')
  stepProblems(
    `${LIVE_FONT_JOB}: the secret scan`,
    scan,
    LIVE_FONT_RAN,
    [LIVE_FONT_SCAN],
    check
  )
  const uploads = rows.filter(
    (step) =>
      String(step.uses).startsWith('actions/upload-artifact') && !startLogUpload(step)
  )
  const proof = uploads.find((step) => same(step.with, LIVE_FONT_ARTIFACTS.proof))
  const host = uploads.find((step) => same(step.with, LIVE_FONT_ARTIFACTS.host))
  check(
    uploads.length === 2 &&
      uploads.every((step) => step.uses === 'actions/upload-artifact@v4') &&
      proof?.if === LIVE_FONT_SCANNED &&
      indexOf(job, (step) => step === proof) > indexOf(job, (step) => step === scan) &&
      host?.if === 'always()',
    `${LIVE_FONT_JOB}: upload the proof as ${LIVE_FONT_ARTIFACTS.proof.name} only once the scan cleared it, and the host evidence as ${LIVE_FONT_ARTIFACTS.host.name} on every outcome, each kept for 7 days and failing when it is missing`
  )
}

/** Every rule android-native.yml keeps; an empty list means it keeps them all. */
export function androidNativeProblems(workflow, script, googleScript) {
  const problems = []
  const check = (ok, message) => {
    if (!ok) problems.push(message)
  }
  workflowProblems(workflow, check)
  for (const name of JOBS) jobProblems(name, workflow?.jobs?.[name], check)
  releaseProblems(workflow?.jobs?.[RELEASE_JOB], check)
  networkProblems(workflow?.jobs?.[NETWORK_JOB], String(script ?? ''), check)
  googleProblems(workflow?.jobs?.[GOOGLE_JOB], String(googleScript ?? ''), check)
  liveFontProblems(workflow?.jobs?.[LIVE_FONT_JOB], check)
  testStoreProblems(workflow?.jobs?.[TEST_STORE_JOB], check)
  upgradeProblems(workflow?.jobs?.[UPGRADE_JOB], check)
  return problems
}

export function readAndroidNative(read = (file) => fs.readFileSync(file, 'utf8')) {
  return {
    workflow: parse(read(WORKFLOW)),
    script: read(NETWORK_SCRIPT),
    googleScript: read(GOOGLE_SCRIPT),
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  const { workflow, script, googleScript } = readAndroidNative()
  const problems = androidNativeProblems(workflow, script, googleScript)
  if (problems.length) {
    console.error(problems.join('\n'))
    process.exitCode = 1
  } else console.log('android-native.yml keeps every Android guard.')
}
