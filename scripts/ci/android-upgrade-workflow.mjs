// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b review finding 7 (spec-6-15 D13 and D15): the rules android-native.yml's two
// every-step upgrade jobs keep, beside the rest of android-native-workflow.mjs, which calls them:
//
//   android-test-store   the Test Store journey, one leg per build and scenario plus the paid
//                        over-install from the previous step. The only job that reads a secret:
//                        the Test Store project's two keys, refused unless the public one is a
//                        test_ key before anything is installed, seen by four steps only (the key
//                        check, the local API, the journey's key file, the evidence scan), none of
//                        which builds anything, and kept out of the evidence by a scan before it
//                        uploads.
//   android-upgrade      the previous step's Release build used, then this head's installed over
//                        it, by scripts/run-upgrade-journey.mjs.
import { neutralizedRun, requiredLineProblems } from './ios-native-workflow.mjs'
import { TEST_STORE_LEGS } from './android-test-store-legs.mjs'

export const TEST_STORE_JOB = 'android-test-store'
export const UPGRADE_JOB = 'android-upgrade'
export const PUBLIC_KEY = 'REVENUECAT_TEST_STORE_API_KEY'
export const SECRET_KEY = 'REVENUECAT_TEST_STORE_SECRET_API_KEY'
const ref = (name) => `\${{ secrets.${name} }}`
const BOTH_KEYS = { [PUBLIC_KEY]: ref(PUBLIC_KEY), [SECRET_KEY]: ref(SECRET_KEY) }
/** The steps that may see a Test Store key, by id, and exactly the secret env each gets. */
export const SECRET_STEPS = Object.freeze({
  test_store_keys: BOTH_KEYS,
  api: { REVENUECAT_SECRET_API_KEY: ref(SECRET_KEY) },
  test_store_secrets_env: BOTH_KEYS,
  test_store_scan: BOTH_KEYS,
})
export const KEY_CHECK = 'node scripts/ci/test-store-ci-keys.mjs check'
export const KEY_FILE =
  'node scripts/ci/test-store-ci-keys.mjs write "$RUNNER_TEMP/test-store.env"'
export const API_START = 'node scripts/start-api-e2e-with-workers.mjs'
export const TEST_STORE_BUILD = 'node scripts/ci/android-test-store-legs.mjs build'
export const TEST_STORE_RUN = 'node scripts/ci/android-test-store-legs.mjs run'
export const STARTUP_LANE = 'minified-test-store-startup'
export const STARTUP_SELECTED =
  "${{ !cancelled() && steps.test_store_build.outcome == 'success' && inputs.lane == 'minified-test-store-startup' }}"
export const FULL_NATIVE_LANES = "${{ inputs.lane != 'minified-test-store-startup' }}"
const STARTUP_ENV = "${{ inputs.lane == 'minified-test-store-startup' && '1' || '' }}"
const TEST_STORE_MATRIX =
  "${{ fromJSON(inputs.lane == 'minified-test-store-startup' && '[\"minified-purchase\"]' || '" +
  JSON.stringify(Object.keys(TEST_STORE_LEGS)) +
  "') }}"
export const UPGRADE_BASE = 'node scripts/ci/upgrade-base.mjs >> "$GITHUB_OUTPUT"'
export const BASE_CHECKOUT = 'node scripts/ci/upgrade-builds.mjs base-checkout'
export const TEST_STORE_BASE_BUILD =
  'node scripts/ci/android-test-store-legs.mjs build-base'
export const TEST_STORE_UPGRADE_IF =
  "${{ !cancelled() && steps.test_store_build.outcome == 'success' && endsWith(matrix.leg, '-upgrade') }}"
const CANDIDATE_BUILD = 'node scripts/ci/upgrade-builds.mjs android-candidate'
const CANDIDATE_READY =
  "${{ !cancelled() && steps.candidate_build.outcome == 'success' }}"
const MEMORY_CONTROL_READY =
  "${{ !cancelled() && matrix.predecessor == 'sdk57' && steps.candidate_build.outcome == 'success' }}"
const RELEASE_PREDECESSORS = [
  { predecessor: 'sdk57', artifact: 'android-upgrade' },
  { predecessor: 'sdk54-direct', artifact: 'android-upgrade-direct-54' },
]
const SERVICES_READY =
  "${{ !cancelled() && steps.upgrade_services.outcome == 'success' }}"
const HARDWARE_READY =
  "${{ !cancelled() && steps.upgrade_hardware.outcome == 'success' }}"
const UPGRADE_READY =
  "${{ !cancelled() && steps.upgrade_builds.outcome == 'success' && steps.upgrade_image.outcome == 'success' }}"
const MEMORY_CANDIDATE_READY =
  "${{ !cancelled() && steps.memory_builds.outcome == 'success' }}"
const MEMORY_READY =
  "${{ !cancelled() && steps.memory_candidate_build.outcome == 'success' && steps.upgrade_image.outcome == 'success' }}"
export const UPGRADE_BUILDS = 'node scripts/ci/upgrade-builds.mjs android-d13'
export const TEST_STORE_SCAN = `node scripts/check-artifact-secrets.mjs --names ${PUBLIC_KEY},${SECRET_KEY} "$RUNNER_TEMP/android-test-store/evidence"`
const MEMORY_CONTROL =
  'node scripts/ci/upgrade-builds.mjs memory-control-sha >> "$GITHUB_OUTPUT"'
const MEMORY_BUILDS = [
  'node scripts/ci/upgrade-builds.mjs memory-control-checkout',
  'node scripts/ci/upgrade-builds.mjs android-memory-control',
]
const MEMORY_CANDIDATE_BUILD = [
  'node scripts/ci/upgrade-builds.mjs android-memory-candidate',
  'bash scripts/ci/stop-gradle-daemons.sh apps/mobile/android',
]
export const UPGRADE_RUN =
  'bash scripts/ci/android-upgrade-with-metro.sh "$RUNNER_TEMP/upgrade-base" /tmp/cc68-upgrade-metro.log node scripts/run-upgrade-journey.mjs --platform android --device emulator-5554 --base-debug "$RUNNER_TEMP/upgrade/base-story68-debug.apk" --base "$RUNNER_TEMP/upgrade/base-story68-release.apk" --head "$RUNNER_TEMP/upgrade/head-story68-release.apk" --out "$RUNNER_TEMP/android-upgrade"'
// Story 6.15d AC2 (learning path Step 121): memory uses SDK 55 and its matching Metro.
export const MEMORY_RUN =
  'bash scripts/ci/android-upgrade-with-metro.sh "$RUNNER_TEMP/memory-control" /tmp/cc68-memory-metro.log node scripts/run-memory-journey.mjs --platform android --device emulator-5554 --control-debug "$RUNNER_TEMP/upgrade/control-story68-debug.apk" --control "$RUNNER_TEMP/upgrade/control-story68-release.apk" --candidate "$RUNNER_TEMP/upgrade/memory-head-story68-release.apk" --out "$RUNNER_TEMP/android-memory"'
export const MEMORY_SCAN =
  'node scripts/ci/native-ios-app-secret-scan.mjs "$RUNNER_TEMP/android-memory" "$CC68_HARNESS_DIR"'
const MEMORY_SHAS = {
  MEMORY_CONTROL_SHA: '${{ steps.memory_control.outputs.sha }}',
  MEMORY_CANDIDATE_SHA: '${{ steps.upgrade_base.outputs.head }}',
}
export const UPGRADE_SCAN =
  'node scripts/ci/native-ios-app-secret-scan.mjs "$RUNNER_TEMP/android-upgrade" "$CC68_HARNESS_DIR"'
const UPGRADE_SHAS = {
  UPGRADE_BASE_SHA: '${{ steps.upgrade_base.outputs.sha }}',
  UPGRADE_HEAD_SHA: '${{ steps.upgrade_base.outputs.head }}',
}
export const ARTIFACTS = Object.freeze({
  testStore: {
    name: 'android-test-store-${{ matrix.leg }}-${{ github.run_attempt }}',
    path: '${{ runner.temp }}/android-test-store/evidence/',
    'retention-days': 7,
    'if-no-files-found': 'error',
  },
  upgrade: {
    name: '${{ matrix.artifact }}-${{ github.run_attempt }}',
    path: '${{ runner.temp }}/android-upgrade/',
    'retention-days': 7,
    'if-no-files-found': 'error',
  },
  memory: {
    name: 'android-memory-${{ github.run_attempt }}',
    path: '${{ runner.temp }}/android-memory/',
    'retention-days': 7,
    'if-no-files-found': 'error',
  },
  upgradeHost: {
    name: '${{ matrix.artifact }}-host-${{ github.run_attempt }}',
    path: '_bmad-output/test-artifacts/story-6-8/runtime/public-evidence/',
    'retention-days': 7,
    'if-no-files-found': 'error',
  },
})
// What builds a Release app or prepares its project, in a step's own command.
const RELEASE_BUILD =
  /bundleRelease|assembleRelease|CC68_RELEASE_PROOF_LOOPBACK|--configuration Release|EAS_BUILD_PROFILE/

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const steps = (job) => job?.steps ?? []
const indexOf = (job, predicate) => steps(job).findIndex(predicate)
const byId = (job, id) => steps(job).find((step) => step.id === id)
const ordered = (positions) =>
  positions.every((at, i) => at >= 0 && (i === 0 || at > positions[i - 1]))
const isUpload = (step) => String(step.uses).startsWith('actions/upload-artifact')
const SUPABASE_LOG_IF = "${{ !cancelled() && steps.supabase.outcome == 'failure' }}"
const TEST_STORE_SUPABASE_LOG_IF =
  "${{ !cancelled() && steps.supabase.outcome == 'failure' && inputs.lane != 'minified-test-store-startup' }}"
const startLogUpload = (step, condition = SUPABASE_LOG_IF) =>
  isUpload(step) &&
  step.with?.path === '${{ runner.temp }}/supabase-start/start.log' &&
  step.if === condition
const emulator = (step) => step?.uses === 'reactivecircus/android-emulator-runner@v2'

/**
 * CodeRabbit on PR 343: a rerun of a job keeps its run id, and upload-artifact@v4 refuses a name
 * an earlier attempt already uploaded (overwrite is off), so every evidence upload of the jobs
 * Story 6.15b added names its attempt and a rerun keeps the first attempt's evidence beside its
 * own.
 */
export const ATTEMPT = '-${{ github.run_attempt }}'
export function attemptProblems(name, job, check) {
  const setupCondition =
    name === TEST_STORE_JOB ? TEST_STORE_SUPABASE_LOG_IF : SUPABASE_LOG_IF
  for (const step of steps(job).filter(
    (item) => isUpload(item) && !startLogUpload(item, setupCondition)
  ))
    check(
      String(step.with?.name ?? '').endsWith(ATTEMPT) &&
        step.with?.overwrite === undefined,
      `${name}: "${step.name ?? step.with?.name}" must name its run attempt (${ATTEMPT}), so a rerun uploads beside the first attempt instead of failing on its name`
    )
}

/** The whole history: the job reads commits before HEAD (the previous step, a proof's run). */
export function fullHistoryProblems(name, job, check, why) {
  const [checkout] = steps(job)
  check(
    checkout?.uses === 'actions/checkout@v4' && checkout.with?.['fetch-depth'] === 0,
    `${name}: check out the whole history, ${why}`
  )
}

export const HOST_EVIDENCE = 'node scripts/e2e-share-card/public-evidence.mjs'
/**
 * CodeRabbit on PR 343: the host evidence upload fails on a fresh runner unless the step that
 * selects and scans it ran first, on every outcome, as an Android API 36 job.
 */
export function hostEvidenceProblems(name, job, host, check) {
  const select = indexOf(
    job,
    (step) =>
      step.run === HOST_EVIDENCE &&
      step.if === 'always()' &&
      step.env?.CC68_CI_PLATFORM === 'android' &&
      String(step.env?.CC68_CI_API) === '36' &&
      step.env?.CC68_CI_JOB_STATUS === '${{ job.status }}'
  )
  check(
    select >= 0 && select < indexOf(job, (step) => step === host),
    `${name}: select and scan the host evidence (${HOST_EVIDENCE}) on every outcome before its upload`
  )
}

/** A step that must exist on exactly its condition and run its lines, failing its job. */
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

// An expression that reads the secrets context; a file named check-artifact-secrets.mjs is not one.
const readsSecret = (value) => /\$\{\{[^}]*\bsecrets\./.test(JSON.stringify(value ?? {}))
const BUILDS =
  /prebuild|gradle|worklets-staged|upgrade-builds|android-test-store-legs\.mjs build/

/** One step that reads a secret: one of the four, exactly its keys through its env, no build. */
function secretStepProblems(name, step, check) {
  const allowed = name === TEST_STORE_JOB ? SECRET_STEPS[step.id] : undefined
  const { env, ...body } = step
  const secretEnv = Object.fromEntries(
    Object.entries(env ?? {}).filter(([, value]) => readsSecret(value))
  )
  check(
    !!allowed && same(secretEnv, allowed) && !readsSecret(body),
    `${name}: "${step.name ?? step.id}" may not read a secret; only ${Object.keys(SECRET_STEPS).join(', ')} of ${TEST_STORE_JOB} read the Test Store keys, each exactly its own, through its env`
  )
  const run = String(step.run ?? '')
  check(
    !RELEASE_BUILD.test(run) && !BUILDS.test(run),
    `${name}: "${step.name ?? step.id}" sees a Test Store key, so it must build nothing, a Release build least of all`
  )
}

/**
 * Secrets: the workflow and every job but android-test-store read none; there only the four
 * allowed steps do, each exactly its keys and only through its env, and none of them builds.
 */
export function secretProblems(workflow, check) {
  const { jobs, ...top } = workflow ?? {}
  check(!readsSecret(top), 'android-native.yml: no secret at the workflow level')
  for (const [name, job] of Object.entries(jobs ?? {})) {
    const { steps: rows, ...rest } = job ?? {}
    check(
      !readsSecret(rest),
      `${name}: no secret at the job level, where every step would see it`
    )
    for (const step of (rows ?? []).filter(readsSecret))
      secretStepProblems(name, step, check)
  }
}

/** android-test-store: the legs, the key check first, the API, the build, the journey, the scan. */
export function testStoreProblems(job, check) {
  testStoreSetupProblems(job, check)
  testStoreRunProblems(job, check)
}

/** The legs, the whole history, the key check before anything is installed, and the API. */
function testStoreSetupProblems(job, check) {
  check(
    job?.strategy?.['fail-fast'] === false &&
      same(job?.strategy?.matrix, { leg: TEST_STORE_MATRIX }) &&
      job?.env?.TEST_STORE_LEG === '${{ matrix.leg }}' &&
      job?.env?.TEST_STORE_STARTUP_ONLY === STARTUP_ENV &&
      job?.env?.REDIS_URL === 'redis://127.0.0.1:6379' &&
      job?.services?.redis?.image === 'redis:7-alpine',
    `${TEST_STORE_JOB}: one leg each of ${Object.keys(TEST_STORE_LEGS).join(', ')}, none cancelling another, on the job's own Redis`
  )
  fullHistoryProblems(
    TEST_STORE_JOB,
    job,
    check,
    'so the upgrade leg finds the previous step'
  )
  attemptProblems(TEST_STORE_JOB, job, check)
  const keys = byId(job, 'test_store_keys')
  stepProblems(`${TEST_STORE_JOB}: the key check`, keys, undefined, [KEY_CHECK], check)
  check(
    indexOf(job, (step) => step === keys) >= 0 &&
      indexOf(job, (step) => step === keys) ===
        indexOf(job, (step) => step.uses === './.github/actions/install') - 1,
    `${TEST_STORE_JOB}: refuse the keys right before the install, before anything is installed or built`
  )
  const api = byId(job, 'api')
  check(
    !!api &&
      api.if === undefined &&
      api.env?.TEST_ENV === 'local' &&
      api.env?.DATABASE_URL === '${{ env.LOCAL_DATABASE_URL }}' &&
      String(api.run ?? '').includes(API_START) &&
      Object.keys(api.env ?? {})
        .filter((key) => /REVENUECAT/.test(key))
        .join() === 'REVENUECAT_SECRET_API_KEY',
    `${TEST_STORE_JOB}: start the local API with TEST_ENV=local and the Test Store secret key only`
  )
}

/** The builds, the journey, the scan, the upload, in order, and no Release build at all. */
function testStoreRunProblems(job, check) {
  const rows = steps(job)
  const keys = byId(job, 'test_store_keys')
  const api = byId(job, 'api')
  stepProblems(
    `${TEST_STORE_JOB}: the build`,
    byId(job, 'test_store_build'),
    undefined,
    [TEST_STORE_BUILD],
    check
  )
  stepProblems(
    `${TEST_STORE_JOB}: the previous step's commit`,
    byId(job, 'upgrade_base'),
    TEST_STORE_UPGRADE_IF,
    [UPGRADE_BASE],
    check
  )
  const base = byId(job, 'base_build')
  stepProblems(
    `${TEST_STORE_JOB}: the previous step's build`,
    base,
    "${{ !cancelled() && steps.upgrade_base.outcome == 'success' }}",
    [BASE_CHECKOUT, TEST_STORE_BASE_BUILD],
    check
  )
  check(
    base?.env?.UPGRADE_BASE_SHA === UPGRADE_SHAS.UPGRADE_BASE_SHA,
    `${TEST_STORE_JOB}: build the previous step at the commit upgrade-base.mjs found`
  )
  const keyFile = byId(job, 'test_store_secrets_env')
  stepProblems(
    `${TEST_STORE_JOB}: the journey's key file`,
    keyFile,
    undefined,
    [KEY_FILE],
    check
  )
  const journey = byId(job, 'test_store_journey')
  check(
    emulator(journey) &&
      journey.if === undefined &&
      journey.with?.script === TEST_STORE_RUN &&
      journey.with?.['api-level'] === 36 &&
      same(journey.env, UPGRADE_SHAS) &&
      Number.isInteger(journey['timeout-minutes']),
    `${TEST_STORE_JOB}: run ${TEST_STORE_RUN} on an API 36 emulator after every earlier success, with its own limit`
  )
  const scan = byId(job, 'test_store_scan')
  const provenance = byId(job, 'test_store_provenance')
  stepProblems(
    `${TEST_STORE_JOB}: the selected startup build provenance`,
    provenance,
    STARTUP_SELECTED,
    ['node scripts/ci/android-test-store-provenance.mjs'],
    check
  )
  check(
    provenance?.['timeout-minutes'] === 8 &&
      ordered([
        indexOf(job, (step) => step.id === 'test_store_build'),
        indexOf(job, (step) => step === journey),
        indexOf(job, (step) => step === provenance),
        indexOf(job, (step) => step === scan),
      ]),
    `${TEST_STORE_JOB}: collect bounded provenance after the selected startup and before scanning`
  )
  stepProblems(
    `${TEST_STORE_JOB}: the evidence scan`,
    scan,
    "${{ !cancelled() && (steps.test_store_journey.outcome != 'skipped' || steps.test_store_provenance.outcome != 'skipped') }}",
    [TEST_STORE_SCAN],
    check
  )
  const isSetupLog = (step) => startLogUpload(step, TEST_STORE_SUPABASE_LOG_IF)
  const uploads = rows.filter((step) => isUpload(step) && !isSetupLog(step))
  const setupLogs = rows.filter(isSetupLog)
  check(
    setupLogs.length === 1,
    `${TEST_STORE_JOB}: the isolated startup diagnosis uploads no raw Supabase setup log`
  )
  check(
    uploads.length === 1 &&
      uploads[0].uses === 'actions/upload-artifact@v4' &&
      uploads[0].if ===
        "${{ !cancelled() && steps.test_store_scan.outcome == 'success' }}" &&
      same(uploads[0].with, ARTIFACTS.testStore),
    `${TEST_STORE_JOB}: upload the evidence once, as ${ARTIFACTS.testStore.name}, only once the scan cleared it, kept for 7 days`
  )
  check(
    ordered([
      indexOf(job, (step) => step === keys),
      indexOf(job, (step) => step.uses === './.github/actions/install'),
      indexOf(job, (step) => step.uses === './.github/actions/start-local-supabase'),
      indexOf(job, (step) => step === api),
      indexOf(job, (step) => step.id === 'test_store_build'),
      indexOf(job, (step) => step === base),
      indexOf(job, (step) => String(step.run).includes('stop-gradle-daemons.sh')),
      indexOf(job, (step) => step === keyFile),
      indexOf(job, (step) => step === journey),
      indexOf(job, (step) => step === scan),
      indexOf(job, (step) => step === uploads[0]),
    ]),
    `${TEST_STORE_JOB}: check the keys, install, start Supabase and the API, build, build the previous step, stop the daemons, write the key file, run the journey, scan, then upload`
  )
  check(
    !rows.some((step) => RELEASE_BUILD.test(String(step.run ?? ''))),
    `${TEST_STORE_JOB}: builds debuggable apps only; a Test Store key crashes a Release build on purpose`
  )
}

/** android-upgrade: the previous step and this head built, then the journey, scan and upload. */
export function upgradeProblems(job, check) {
  const rows = steps(job)
  fullHistoryProblems(UPGRADE_JOB, job, check, 'so the previous step can be found')
  attemptProblems(UPGRADE_JOB, job, check)
  check(
    same(job?.strategy?.matrix?.include, RELEASE_PREDECESSORS) &&
      job?.strategy?.['fail-fast'] === false,
    `${UPGRADE_JOB}: run the SDK 57 and direct SDK 54 retention routes without suppressing either`
  )
  const base = byId(job, 'upgrade_base')
  stepProblems(
    `${UPGRADE_JOB}: the previous step's commit`,
    base,
    undefined,
    [UPGRADE_BASE],
    check
  )
  check(
    base?.env?.UPGRADE_PREDECESSOR === '${{ matrix.predecessor }}',
    `${UPGRADE_JOB}: bind predecessor resolution to the required matrix route`
  )
  const checkout = byId(job, 'base_checkout')
  stepProblems(
    `${UPGRADE_JOB}: the previous step's install`,
    checkout,
    undefined,
    [BASE_CHECKOUT],
    check
  )
  check(
    checkout?.env?.UPGRADE_BASE_SHA === UPGRADE_SHAS.UPGRADE_BASE_SHA,
    `${UPGRADE_JOB}: check out the commit upgrade-base.mjs found`
  )
  const builds = byId(job, 'upgrade_builds')
  stepProblems(`${UPGRADE_JOB}: the builds`, builds, undefined, [UPGRADE_BUILDS], check)
  const candidate = byId(job, 'candidate_build')
  stepProblems(
    `${UPGRADE_JOB}: the independent candidate build`,
    candidate,
    undefined,
    [CANDIDATE_BUILD],
    check
  )
  const services = byId(job, 'upgrade_services')
  check(
    !!services &&
      services.if === CANDIDATE_READY &&
      services['continue-on-error'] === undefined &&
      ['scripts/e2e-share-card/auth.mjs', 'run-story68-native.mjs serve'].every((part) =>
        String(services.run).includes(part)
      ),
    `${UPGRADE_JOB}: start the owned auth and API once the candidate build succeeds`
  )
  const hardware = byId(job, 'upgrade_hardware')
  stepProblems(
    `${UPGRADE_JOB}: the emulator hardware gate`,
    hardware,
    SERVICES_READY,
    ['test -r /dev/kvm && test -w /dev/kvm'],
    check
  )
  const image = byId(job, 'upgrade_image')
  stepProblems(
    `${UPGRADE_JOB}: the emulator image`,
    image,
    HARDWARE_READY,
    ['bash scripts/ci/android-sdk-install.sh'],
    check
  )
  const journey = byId(job, 'upgrade')
  check(
    emulator(journey) &&
      journey.if === UPGRADE_READY &&
      !journey['continue-on-error'] &&
      journey.with?.script === UPGRADE_RUN &&
      journey.with?.['api-level'] === 36 &&
      same(journey.env, UPGRADE_SHAS) &&
      Number.isInteger(journey['timeout-minutes']),
    `${UPGRADE_JOB}: run the upgrade journey after the retention build and API 36 image succeed, with its own limit`
  )
  const scan = byId(job, 'upgrade_scan')
  stepProblems(
    `${UPGRADE_JOB}: the evidence scan`,
    scan,
    "${{ !cancelled() && steps.upgrade.outcome != 'skipped' }}",
    [UPGRADE_SCAN],
    check
  )
  const uploads = rows.filter((step) => isUpload(step) && !startLogUpload(step))
  const proof = uploads.find((step) => same(step.with, ARTIFACTS.upgrade))
  const host = uploads.find((step) => same(step.with, ARTIFACTS.upgradeHost))
  memoryProblems(job, { uploads, proof, host }, check)
  check(
    uploads.length === 3 &&
      proof?.if === "${{ !cancelled() && steps.upgrade_scan.outcome == 'success' }}" &&
      host?.if === 'always()',
    `${UPGRADE_JOB}: upload the scanned upgrade evidence as ${ARTIFACTS.upgrade.name} and the host evidence as ${ARTIFACTS.upgradeHost.name}`
  )
  hostEvidenceProblems(UPGRADE_JOB, job, host, check)
  check(
    ordered([
      indexOf(job, (step) => step === base),
      indexOf(job, (step) => step.uses === './.github/actions/install'),
      indexOf(job, (step) => step.uses === './.github/actions/start-local-supabase'),
      indexOf(job, (step) => step.id === 'runtime'),
      indexOf(job, (step) => step === candidate),
      indexOf(job, (step) => step === checkout),
      indexOf(job, (step) => step === builds),
      indexOf(job, (step) => String(step.run).includes('stop-gradle-daemons.sh')),
      indexOf(job, (step) => step === services),
      indexOf(job, (step) => step === hardware),
      indexOf(job, (step) => step === image),
      indexOf(job, (step) => step === journey),
      indexOf(job, (step) => step === scan),
      indexOf(job, (step) => step === proof),
    ]),
    `${UPGRADE_JOB}: prepare the runtime, build the candidate before the predecessor, start the services and emulator, run the journey, scan, then upload`
  )
}

/**
 * Story 6.15c T11 (spec-6-15 D12, learning path Step 119): the Release memory run on its own
 * emulator after the upgrade journey, whatever the journey found, its evidence scanned before its
 * upload and uploaded before the host evidence.
 */
function memoryProblems(job, { uploads, proof, host }, check) {
  // Review L3: every capped step can use its whole limit and the job still ends on its own.
  const capped = steps(job).reduce((sum, step) => sum + (step['timeout-minutes'] ?? 0), 0)
  check(
    capped < job?.['timeout-minutes'],
    `${UPGRADE_JOB}: the job limit must exceed the sum of its step limits (${capped} minutes)`
  )
  const control = byId(job, 'memory_control')
  stepProblems(
    `${UPGRADE_JOB}: the SDK 55 memory control revision`,
    control,
    "${{ matrix.predecessor == 'sdk57' }}",
    [MEMORY_CONTROL],
    check
  )
  const controlBuilds = byId(job, 'memory_builds')
  stepProblems(
    `${UPGRADE_JOB}: the SDK 55 memory control builds`,
    controlBuilds,
    MEMORY_CONTROL_READY,
    MEMORY_BUILDS,
    check
  )
  const candidateBuild = byId(job, 'memory_candidate_build')
  stepProblems(
    `${UPGRADE_JOB}: the separate Release memory candidate build`,
    candidateBuild,
    MEMORY_CANDIDATE_READY,
    MEMORY_CANDIDATE_BUILD,
    check
  )
  check(
    Number.isInteger(candidateBuild?.['timeout-minutes']) &&
      candidateBuild['timeout-minutes'] > 0,
    `${UPGRADE_JOB}: the separate Release memory candidate build has its own limit`
  )
  const memory = byId(job, 'memory')
  check(
    emulator(memory) &&
      memory.if === MEMORY_READY &&
      !memory['continue-on-error'] &&
      memory.with?.script === MEMORY_RUN &&
      memory.with?.['api-level'] === 36 &&
      same(memory.env, MEMORY_SHAS) &&
      Number.isInteger(memory['timeout-minutes']),
    `${UPGRADE_JOB}: measure Release memory on an API 36 emulator after the builds succeed, with its own limit`
  )
  const memoryScan = byId(job, 'memory_scan')
  stepProblems(
    `${UPGRADE_JOB}: the memory evidence scan`,
    memoryScan,
    "${{ !cancelled() && steps.memory.outcome != 'skipped' }}",
    [MEMORY_SCAN],
    check
  )
  const memoryProof = uploads.find((step) => same(step.with, ARTIFACTS.memory))
  check(
    memoryProof?.if === "${{ !cancelled() && steps.memory_scan.outcome == 'success' }}" &&
      ordered([
        indexOf(job, (step) => step === control),
        indexOf(job, (step) => step === proof),
        indexOf(job, (step) => step === controlBuilds),
        indexOf(job, (step) => step === candidateBuild),
        indexOf(job, (step) => step === memory),
        indexOf(job, (step) => step === memoryScan),
        indexOf(job, (step) => step === memoryProof),
        indexOf(job, (step) => step === host),
      ]),
    `${UPGRADE_JOB}: after the upgrade evidence, measure memory, scan, upload it as ${ARTIFACTS.memory.name}, then the host evidence`
  )
}
