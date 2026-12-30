// Story 6.15 D6, C-13 and IOS-01/02: the rules the three iOS native workflows keep. No macOS job
// runs on a pull request or gates a merge (owner rule, 2026-11-13).
//
//   ios-native-jobs.yml      the iOS jobs, called for one commit `sha`: a client scanned before it
//                            is cached and installed only from that scan, every shard with its own
//                            runtime, budget and fail-closed evidence, a run that fails on a
//                            skipped or partial shard, the AC3 live font-scale proof on the Release
//                            test build (Story 6.15), one leg per screen with a job that fails
//                            unless every leg passed, and every job proving it checked out `sha`.
//   ios-native.yml           nightly on main, for the Release app build alone, and a manual
//                            dispatch, which runs every job and saves no cache: ios-build builds
//                            and scans the dispatched commit's own client and hands it to the
//                            shards and Expo Go as an artifact.
//   ios-native-canary.yml    by hand, with ios26-canary: the shards and Expo Go on the iOS 26.5
//                            simulator of macos-26. Only it passes the input, and it gates nothing.
//
// Every job that drives Maestro runs by hand only (owner, 2026-12-29), and so do ios-build and
// ios-legacy-build, whose apps only those jobs install. ios-app-build stays nightly without its
// Maestro launch proof. The hosted Mac never passed ios-shard, ios-expo-go and ios-story65 on the
// latest iOS (owner, 2026-12-25).
//
// The rules check that each control is present, eligible to run (no disabled or bypassable
// condition) and able to fail its job.
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { parse } from 'yaml'
import { helperProblems } from './ios-native-helpers.mjs'
import { shardsOf } from './native-matrix-shards.mjs'
import { LIVE_FONT_BUILDS, LIVE_FONT_SCREENS } from './ios-live-font-legs.mjs'

export const NIGHTLY_WORKFLOW = '.github/workflows/ios-native.yml'
export const JOBS_WORKFLOW = '.github/workflows/ios-native-jobs.yml'
export const CANARY_WORKFLOW = '.github/workflows/ios-native-canary.yml'
export const WORKFLOW_FILES = [NIGHTLY_WORKFLOW, JOBS_WORKFLOW, CANARY_WORKFLOW]
export const CANARY_INPUT = 'ios26-canary'
const IPAD_INPUT = 'ipad-evidence'
const LATEST_IOS_INPUT = 'latest-ios'
const SDK27_SELECTOR = 'node scripts/ci/ios-sdk27-environment.mjs select'
const LEGACY_BUILD_JOB = 'ios-legacy-build'
export const CANARY_JOB = 'ios-native-canary'
export const CANARY_RUN_NAME = 'iOS 26.5 canary ${{ github.sha }}'
const CANARY_CONCURRENCY = { group: 'ios-native-canary', 'cancel-in-progress': false }
const NIGHTLY = /^([0-5]?\d) ([01]?\d|2[0-3]) \* \* \*$/
export const MACOS_JOBS = [
  'ios-build',
  'ios-shard',
  'ios-expo-go',
  'ios-app-build',
  'ios-live-font',
  'ios-upgrade',
  LEGACY_BUILD_JOB,
  'ios-test-store',
  'ios-story65',
]
// The client and the Release app build on macos-26 with Xcode 26.4 or later, which SDK 56 needs;
// the shards and Expo Go run that client on macos-15's iOS 18.5 simulator, from Xcode 16.4, and
// only under the canary on macos-26's iOS 26.5 simulator.
const BUILDER_RUNNER = "${{ inputs.latest-ios && 'xcode-27' || 'macos-26' }}"
const CONSUMER_RUNNER =
  "${{ inputs.latest-ios && 'xcode-27' || (inputs.ios26-canary && 'macos-26' || 'macos-15') }}"
const CONSUMER_XCODE = "${{ inputs.ios26-canary && '26.4+' || '16.4' }}"
export const RUNNERS = {
  'ios-build': BUILDER_RUNNER,
  'ios-shard': CONSUMER_RUNNER,
  'ios-expo-go': CONSUMER_RUNNER,
  'ios-app-build': BUILDER_RUNNER,
  'ios-live-font': BUILDER_RUNNER,
  'ios-upgrade': BUILDER_RUNNER,
  [LEGACY_BUILD_JOB]: 'macos-26',
  'ios-test-store': BUILDER_RUNNER,
  'ios-story65': BUILDER_RUNNER,
  'ios-evidence': 'ubuntu-latest',
  'ios-live-font-evidence': 'ubuntu-latest',
}
export const XCODE_CHOICES = {
  'ios-build': '26.4+',
  'ios-shard': CONSUMER_XCODE,
  'ios-expo-go': CONSUMER_XCODE,
  'ios-app-build': '26.4+',
  'ios-live-font': '26.4+',
  'ios-upgrade': '26.4+',
  [LEGACY_BUILD_JOB]: '26.4+',
  'ios-test-store': '26.4+',
  'ios-story65': '26.4+',
}
const XCODE_LABELS = {
  '26.4+': '26.4 or later',
  [CONSUMER_XCODE]: '16.4, or 26.4 or later under the canary,',
}
// Story 6.15 AC3: proves every ios-live-font leg reported its screen passing.
export const LIVE_FONT_EVIDENCE_JOB = 'ios-live-font-evidence'
export const TEST_JOBS = [...MACOS_JOBS, 'ios-evidence', LIVE_FONT_EVIDENCE_JOB]
export const HARNESS_DIRECTORY = '_bmad-output/test-artifacts/story-6-8/runtime'
export const EVIDENCE_PATH = `${HARNESS_DIRECTORY}/public-evidence/`
export const IOS_CLIENT =
  '/tmp/cc68-ios-build/Build/Products/Debug-iphonesimulator/CoutureCastStory68.app'

// Story 6.15 AC3: ios-live-font builds the Story 6.8 Release test build in its own job, since the
// bundle embeds the anon key of that job's stack, and runs the live font-scale driver on it, one
// matrix leg per screen (scripts/ci/ios-live-font-legs.mjs: the four screens took 4 to 5 hours on
// one runner). The canary skips the job: it already runs on the canary's iOS 26 simulator.
export const LIVE_FONT_JOB = 'ios-live-font'
export const LIVE_FONT_IF =
  "${{ github.event_name == 'workflow_dispatch' && !inputs.ipad-evidence && inputs.latest-ios && !inputs.ios26-canary }}"
export const IOS_RELEASE_APP =
  '/tmp/cc68-ios-build/Build/Products/Release-iphonesimulator/CoutureCastStory68.app'
export { LIVE_FONT_SCREENS }
export const LIVE_FONT_NAME =
  'iOS live font scale (${{ matrix.build }}, ${{ matrix.screen }})'
// Every screen, no sibling cancelled: one failed screen still leaves the others' proofs.
export const LIVE_FONT_STRATEGY = Object.freeze({
  'fail-fast': false,
  matrix: { build: [...LIVE_FONT_BUILDS], screen: [...LIVE_FONT_SCREENS] },
})
// The leg's screen reaches the driver through the environment, never spliced into the script.
export const LIVE_FONT_SCREEN_ENV = Object.freeze({
  SCREEN: '${{ matrix.screen }}',
  BUILD: '${{ matrix.build }}',
})
export const LIVE_FONT_BUILD_ENV = Object.freeze({
  BUILD_CONFIGURATION: "${{ matrix.build == 'debug' && 'Debug' || 'Release' }}",
})
const LIVE_FONT_DEBUG_IF = "${{ matrix.build == 'debug' }}"
const LIVE_FONT_RELEASE_IF = "${{ matrix.build == 'release' }}"
const LIVE_FONT_DEBUG_OPEN = [
  'node scripts/e2e-share-card/warm-metro.mjs --platform ios',
  'node scripts/run-story68-native.mjs open --platform ios --device "$device"',
]
const LIVE_FONT_RELEASE_OPEN = 'xcrun simctl launch "$device" com.couturecast.story68'
export const LIVE_FONT_OUT = '"$RUNNER_TEMP/live-font-ios"'
export const LIVE_FONT_PREBUILD =
  'node scripts/run-story68-native.mjs prebuild --platform ios'
export const LIVE_FONT_RELEASE_BUILD =
  'node scripts/run-story68-native.mjs build --platform ios --configuration "$BUILD_CONFIGURATION"'
// Story 6.15 F-00i: plugins/with-text-layout-probe.js links the text layout probe only when
// COUTURE_TEXT_LAYOUT_PROBE=1 at prebuild, and the build checks the project against the same
// variable (assertNativeProbeMode), so both steps carry it. Without it the Release build ships no
// probe and every capture fails as live_font_text_probe_missing (nightly run 43707223465).
export const LIVE_FONT_PROBE_ENV = Object.freeze({ COUTURE_TEXT_LAYOUT_PROBE: '1' })
export const LIVE_FONT_INSTALL =
  'node scripts/ci/native-ios-startup-probe.mjs --for-native-flow --app "/tmp/cc68-ios-build/Build/Products/$BUILD_CONFIGURATION-iphonesimulator/CoutureCastStory68.app"'
const LIVE_FONT_RECORD_ENVIRONMENT =
  'node scripts/ci/ios-sdk27-environment.mjs record "$device" "$RUNNER_TEMP/live-font-ios"'
const LIVE_FONT_PLIST_IF =
  "${{ !cancelled() && matrix.build == 'release' && steps.live_font_build.outcome == 'success' }}"
// Learning path Step 111 (#step-111-expo-sdk-55-upgrade), Story 6.15b decision 6 and review
// finding 3: each built Release app carries neither local network key expo-dev-launcher adds for
// a Debug build, read from the product (scripts/ci/ios-release-local-network.mjs).
export const LIVE_FONT_RELEASE_PLIST = `node scripts/ci/ios-release-local-network.mjs ${IOS_RELEASE_APP}`
export const APP_RELEASE_PLIST =
  'node scripts/ci/ios-release-local-network.mjs "apps/mobile/ios/build/Build/Products/Release-iphonesimulator/$scheme.app"'
// Learning path Step 111 (#step-111-expo-sdk-55-upgrade), Story 6.15b review finding 7 (spec-6-15
// D13): ios-upgrade installs the previous step's Release test build, then this head's over it.
export const UPGRADE_JOB = 'ios-upgrade'
export const UPGRADE_BASE =
  'node scripts/ci/upgrade-base.mjs "${args[@]}" >> "$GITHUB_OUTPUT"'
const UPGRADE_ROUTE_SELECTOR = [
  'args=()',
  'if [ "$UPGRADE_ROUTE" = sdk54-direct ]; then args+=(--from-sdk54); fi',
  UPGRADE_BASE,
].join('\n')
const UPGRADE_ROUTE_ENV = Object.freeze({ UPGRADE_ROUTE: '${{ matrix.predecessor }}' })
export const UPGRADE_CHECKOUT = 'node scripts/ci/upgrade-builds.mjs base-checkout'
export const UPGRADE_BUILDS = 'node scripts/ci/upgrade-builds.mjs ios-d13'
export const CANDIDATE_BUILD = 'node scripts/ci/upgrade-builds.mjs ios-candidate'
export const UPGRADE_BOOT =
  'node scripts/ci/native-ios-startup-probe.mjs --for-native-flow --app "$RUNNER_TEMP/upgrade/base-CoutureCastStory68.app"'
export const UPGRADE_RUN = `node scripts/run-upgrade-journey.mjs --platform ios --device "$device" --base "$RUNNER_TEMP/upgrade/base-CoutureCastStory68.app" --head ${IOS_RELEASE_APP} --out "$RUNNER_TEMP/ios-upgrade"`
export const UPGRADE_SCAN =
  'node scripts/ci/native-ios-app-secret-scan.mjs "$RUNNER_TEMP/ios-upgrade" "$CC68_HARNESS_DIR"'
const UPGRADE_SHAS = Object.freeze({
  UPGRADE_BASE_SHA: '${{ steps.upgrade_base.outputs.sha }}',
  UPGRADE_HEAD_SHA: '${{ steps.upgrade_base.outputs.head }}',
})
export const UPGRADE_ARTIFACT = {
  name: "${{ matrix.predecessor == 'sdk54-direct' && 'ios-upgrade-direct-54' || 'ios-upgrade' }}-${{ github.run_attempt }}",
  path: '${{ runner.temp }}/ios-upgrade/',
  'retention-days': 7,
  'if-no-files-found': 'error',
}
const UPGRADE_JOB_IF =
  "${{ github.event_name == 'workflow_dispatch' && !cancelled() && !inputs.ipad-evidence && inputs.latest-ios && !inputs.ios26-canary && " +
  "(needs.ios-legacy-build.result == 'success' || needs.ios-legacy-build.result == 'failure') }}"
const UPGRADE_BOOT_IF =
  "${{ !cancelled() && steps.candidate_build.outcome == 'success' && " +
  "steps.legacy_import.outcome == 'success' && steps.build_services_stop.outcome == 'success' && " +
  "((matrix.predecessor == 'sdk57' && steps.upgrade_builds.outcome == 'success') || matrix.predecessor == 'sdk54-direct') }}"
const UPGRADE_PREFLIGHT_IF =
  "${{ !cancelled() && steps.upgrade_boot.outcome == 'success' }}"
const UPGRADE_PREFLIGHT_RUN = [
  'device=$(cat /tmp/cc68-simulator)',
  'args=()',
  'if [ "$UPGRADE_ROUTE" = sdk54-direct ]; then',
  '  args+=("$RUNNER_TEMP/ios-upgrade/ios-legacy-build-receipt.json")',
  'fi',
  'node scripts/ci/ios-sdk27-environment.mjs preflight-installed "$device" "$RUNNER_TEMP/upgrade/base-CoutureCastStory68.app" "$RUNNER_TEMP/ios-upgrade" "${args[@]}"',
].join('\n')
const UPGRADE_USE_IF =
  "${{ !cancelled() && steps.upgrade_preflight.outcome == 'success' }}"
const MEMORY_ROUTE = "${{ matrix.predecessor == 'sdk57' }}"
const LEGACY_ROLE =
  "${{ matrix.predecessor == 'sdk57' && 'sdk55-control' || 'sdk54-direct' }}"
const LEGACY_VERIFY =
  'node scripts/ci/ios-legacy-artifact.mjs verify "$LEGACY_ROLE" "$input" "$CC68_HARNESS_DIR/public-build-env.json"'
/** Each shard's newest attempt, where the merge reads it. */
export const SHARD_NEWEST =
  'for shard in 1 2 3 4; do node scripts/ci/run-attempts.mjs newest /tmp/ios-shards "share-card-ios-shard-$shard" "/tmp/ios-shards/shard-$shard"; done'
const LEGACY_DOWNLOAD = {
  pattern: `ios-legacy-${LEGACY_ROLE}-*`,
  path: '${{ runner.temp }}/ios-legacy-downloads',
}
const LEGACY_NEWEST =
  'node scripts/ci/run-attempts.mjs newest "$RUNNER_TEMP/ios-legacy-downloads" "ios-legacy-$LEGACY_ROLE" "$RUNNER_TEMP/ios-legacy-import"'
const LEGACY_COMPILE = 'node scripts/ci/ios-legacy-build.mjs "$LEGACY_ROLE"'
const LEGACY_FIXTURE =
  'node scripts/lib/story68-public-build-env.mjs write "$RUNNER_TEMP/ios-legacy"'
const UPGRADE_UPLOAD_IF = "${{ !cancelled() && steps.upgrade_scan.outcome == 'success' }}"
// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
// Story 6.15d AC2 (spec-6-15 D12): boot a fresh simulator with the SDK 55 control.
export const MEMORY_CONTROL =
  'node scripts/ci/upgrade-builds.mjs memory-control-sha >> "$GITHUB_OUTPUT"'
const MEMORY_CANDIDATE_BUILD = 'node scripts/ci/upgrade-builds.mjs ios-memory-candidate'
const MEMORY_CANDIDATE_BUILD_IF =
  "${{ !cancelled() && matrix.predecessor == 'sdk57' && steps.candidate_build.outcome == 'success' && " +
  "steps.legacy_import.outcome == 'success' }}"
const MEMORY_BOOT_IF =
  "${{ !cancelled() && matrix.predecessor == 'sdk57' && steps.memory_candidate_build.outcome == 'success' && " +
  "steps.legacy_import.outcome == 'success' && steps.build_services_stop.outcome == 'success' }}"
const IOS_MEMORY_APP =
  '"$RUNNER_TEMP/upgrade/memory-ios-derived/Build/Products/Release-iphonesimulator/CoutureCastStory68.app"'
export const MEMORY_BOOT =
  'node scripts/ci/native-ios-startup-probe.mjs --for-native-flow --app "$RUNNER_TEMP/upgrade/control-CoutureCastStory68.app"'
export const MEMORY_RESET = 'node scripts/ci/native-ios-device-cleanup.mjs --strict'
export const MEMORY_RUN = `node scripts/run-memory-journey.mjs --platform ios --device "$device" --control "$RUNNER_TEMP/upgrade/control-CoutureCastStory68.app" --candidate ${IOS_MEMORY_APP} --out "$RUNNER_TEMP/ios-memory"`
export const MEMORY_SCAN =
  'node scripts/ci/native-ios-app-secret-scan.mjs "$RUNNER_TEMP/ios-memory" "$CC68_HARNESS_DIR"'
const MEMORY_SHAS = Object.freeze({
  MEMORY_CONTROL_SHA: '${{ steps.memory_control.outputs.sha }}',
  MEMORY_CANDIDATE_SHA: '${{ steps.upgrade_base.outputs.head }}',
})
const MEMORY_PREFLIGHT_IF =
  "${{ !cancelled() && inputs.latest-ios && steps.memory_boot.outcome == 'success' }}"
const MEMORY_PREFLIGHT = `node scripts/ci/ios-sdk27-environment.mjs preflight "$device" "$RUNNER_TEMP/upgrade/control-CoutureCastStory68.app" ${IOS_MEMORY_APP} "$RUNNER_TEMP/ios-memory" "$RUNNER_TEMP/ios-memory/ios-legacy-build-receipt.json"`
const MEMORY_IF = "${{ !cancelled() && steps.memory_preflight.outcome == 'success' }}"
const MEMORY_SCAN_IF =
  "${{ !cancelled() && steps.memory_preflight.outcome != 'skipped' }}"
export const MEMORY_ARTIFACT = {
  name: 'ios-memory-${{ github.run_attempt }}',
  path: '${{ runner.temp }}/ios-memory/',
  'retention-days': 7,
  'if-no-files-found': 'error',
}
const MEMORY_UPLOAD_IF = "${{ !cancelled() && steps.memory_scan.outcome == 'success' }}"
// CodeRabbit (PR 350): the watch launch follows the memory run (and does not depend on its
// result, which fails when the app is over its memory limit), and both compat proofs keep
// their evidence: the watch launch's scanned, the Release launch's (a production
// Release build in a job with no harness or owned environment) only when it failed.
const WATCH_LAUNCH_IF = "${{ !cancelled() && steps.memory.outcome != 'skipped' }}"
export const WATCH_LAUNCH_SCAN =
  'node scripts/ci/native-ios-app-secret-scan.mjs "$RUNNER_TEMP/ios-compat" "$CC68_HARNESS_DIR"'
const WATCH_LAUNCH_SCAN_IF =
  "${{ !cancelled() && steps.watch_launch.outcome != 'skipped' }}"
export const WATCH_LAUNCH_ARTIFACT = {
  name: 'ios-watch-launch-${{ github.run_attempt }}',
  path: '${{ runner.temp }}/ios-compat/',
  'retention-days': 7,
  'if-no-files-found': 'error',
}
const WATCH_LAUNCH_UPLOAD_IF =
  "${{ !cancelled() && steps.watch_launch_scan.outcome == 'success' }}"
export const LATEST_LAUNCH_ARTIFACT = {
  name: 'ios-latest-launch-${{ github.run_attempt }}',
  path: '${{ runner.temp }}/ios-compat/',
  'retention-days': 7,
  'if-no-files-found': 'error',
}
const LATEST_LAUNCH_UPLOAD_IF =
  "${{ !cancelled() && steps.latest_ios.outcome != 'skipped' }}"
// Story 6.15c review H1: the Release launch (ios-app-build) and the paired watch launch (ios-upgrade).
export const LATEST_IOS_RUN =
  'node scripts/ci/ios-compat.mjs latest-launch --app "apps/mobile/ios/build/Build/Products/Release-iphonesimulator/$scheme.app" --app-id com.couturecast.app --out "$RUNNER_TEMP/ios-compat"'
export const WATCH_LAUNCH_RUN = `node scripts/ci/ios-compat.mjs watch-launch --device "$device" --app ${IOS_RELEASE_APP} --out "$RUNNER_TEMP/ios-compat"`
export const LIVE_FONT_PROOF = `node scripts/run-live-font-proof.mjs --platform ios --device "$device" --build "$BUILD" --screens "$SCREEN" --out ${LIVE_FONT_OUT}`
export const LIVE_FONT_SCAN = `node scripts/ci/native-ios-app-secret-scan.mjs ${LIVE_FONT_OUT} "$CC68_HARNESS_DIR"`
const LIVE_FONT_SCAN_IF = "${{ !cancelled() && steps.live_font.outcome != 'skipped' }}"
const LIVE_FONT_UPLOAD_IF =
  "${{ !cancelled() && steps.live_font_scan.outcome == 'success' }}"
export const LIVE_FONT_ARTIFACT = {
  name: 'ios-live-font-proof-${{ matrix.build }}-${{ matrix.screen }}-${{ github.run_attempt }}',
  path: '${{ runner.temp }}/live-font-ios/',
  'retention-days': 7,
  'if-no-files-found': 'error',
}
export const LIVE_FONT_EVIDENCE_IF =
  "${{ always() && github.event_name == 'workflow_dispatch' && !inputs.ipad-evidence && inputs.latest-ios && !inputs.ios26-canary }}"
export const LIVE_FONT_LEGS_DIRECTORY = '/tmp/ios-live-font'
export const LIVE_FONT_LEGS_DOWNLOAD = Object.freeze({
  pattern: 'ios-live-font-proof-*',
  path: LIVE_FONT_LEGS_DIRECTORY,
})
export const LIVE_FONT_MERGE = `node scripts/ci/ios-live-font-legs.mjs merge ${LIVE_FONT_LEGS_DIRECTORY} "$SHA" "$GITHUB_RUN_ATTEMPT"`
const LIVE_FONT_MERGE_IF = "${{ !cancelled() && steps.exact_head.outcome == 'success' }}"
export const LIVE_FONT_RESULT = 'test "$CC68_LIVE_FONT_RESULT" = success'
export const LIVE_FONT_RESULT_ENV = Object.freeze({
  SHA: '${{ inputs.sha }}',
  CC68_LIVE_FONT_RESULT: '${{ needs.ios-live-font.result }}',
})
// Story 8.8 AC1: the Story 6.5 iOS notification journeys, on the client this job builds.
export const STORY65_JOB = 'ios-story65'
export const STORY65_IF =
  "${{ github.event_name == 'workflow_dispatch' && !inputs.ipad-evidence && !inputs.ios26-canary }}"
export const STORY65_JOURNEYS =
  'node scripts/ci/story65-native-journeys.mjs journeys --platform ios --device "$device" --app /tmp/cc68-ios-build/Build/Products/Debug-iphonesimulator/CoutureCastStory65.app'
export const STORY65_EVIDENCE_PATH = '${{ runner.temp }}/story65-evidence/'
export const STORY65_EVIDENCE_SCAN =
  'node scripts/ci/native-ios-app-secret-scan.mjs "$RUNNER_TEMP/story65-evidence" "$CC68_HARNESS_DIR"'
export const COMMIT = '${{ inputs.sha }}'
export const NIGHTLY_COMMIT = '${{ github.sha }}'
export const NIGHTLY_RUN_NAME =
  "${{ inputs.ipad-evidence && 'iOS iPad evidence' || 'iOS native' }} ${{ github.sha }}"
const IPAD_CALL =
  "${{ github.event_name == 'workflow_dispatch' && inputs.ipad-evidence }}"
const BUILD_IF =
  "${{ github.event_name == 'workflow_dispatch' && (!inputs.ipad-evidence || (inputs.latest-ios && !inputs.ios26-canary)) }}"
const NORMAL_CLIENT_TIMEOUT = 60
const IPAD_CLIENT_TIMEOUT = 130
const CLIENT_TIMEOUT = `\${{ inputs.ipad-evidence && ${IPAD_CLIENT_TIMEOUT} || ${NORMAL_CLIENT_TIMEOUT} }}`
const NORMAL_SHARD_REPORT_IF =
  "${{ always() && github.event_name == 'workflow_dispatch' && !inputs.ipad-evidence }}"
const IPAD_PROBE_ENV = {
  COUTURE_TEXT_LAYOUT_PROBE: "${{ inputs.ipad-evidence && '1' || '0' }}",
}
const IPAD_BOOT =
  'node scripts/ci/native-ios-startup-probe.mjs --for-native-flow --ipad-evidence'
const IPAD_OUT = '"$RUNNER_TEMP/ios-ipad-evidence"'
const IPAD_PROOF = [
  'device=$(cat /tmp/cc68-simulator)',
  `node scripts/ci/ios-sdk27-environment.mjs record-ipad "$device" ${IPAD_OUT}`,
  'node scripts/e2e-share-card/warm-metro.mjs --platform ios',
  'node scripts/run-story68-native.mjs open --platform ios --device "$device"',
  'node scripts/run-story68-native.mjs signin --platform ios --device "$device"',
  `node scripts/ci/ios-ipad-evidence.mjs "$device" ${IPAD_OUT}`,
]
const IPAD_SCAN = `node scripts/ci/native-ios-app-secret-scan.mjs ${IPAD_OUT} "$CC68_HARNESS_DIR"`
const IPAD_CLEANUP = 'node scripts/ci/native-ios-device-cleanup.mjs --strict'
const IPAD_JOB_STEPS = [
  ['ipad_xcodegen', 'app_scan', ['brew install xcodegen']],
  ['ipad_boot', 'ipad_xcodegen', [IPAD_BOOT]],
  ['ipad_proof', 'ipad_boot', IPAD_PROOF],
  ['ipad_scan', 'ipad_proof', [IPAD_SCAN]],
]
const afterIpadStep = (id) =>
  `\${{ !cancelled() && inputs.ipad-evidence && steps.${id}.outcome == 'success' }}`
const IPAD_INPUT_SHAPE = { required: false, type: 'boolean', default: false }
const IPAD_CONCURRENCY = {
  group:
    "ios-native-${{ github.event_name }}-${{ github.sha }}${{ inputs.ipad-evidence && '-ipad-evidence' || '' }}",
  'cancel-in-progress': '${{ !inputs.ipad-evidence }}',
}
// The one shell body every job runs right after its checkout: SHA syntax, then HEAD equality.
export const PROOF = [
  'echo "$SHA" | grep -Eqx \'[0-9a-f]{40}\' || { echo "::error::sha must be a full 40-character commit SHA, got \'$SHA\'"; exit 1; }',
  'test "$(git rev-parse HEAD)" = "$SHA" || { echo "::error::checked out $(git rev-parse HEAD), expected $SHA"; exit 1; }',
  '',
].join('\n')
const ON_DISPATCH = "github.event_name == 'workflow_dispatch'"
const NOT_DISPATCH = "github.event_name != 'workflow_dispatch'"
// Story CC-8.15 (Step 118): every save and setup cache also requires main
// (scripts/ci/cache-policy.mjs MAIN_ONLY), ahead of the dispatch guard.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
const ON_MAIN = "github.ref == 'refs/heads/main'"
// A step may not continue on error, except a main-only cache save (Story CC-8.15): it checks
// nothing, and actions/cache/save only warns on a service error. The shards still need the saved
// client, which "Require the saved development client for the shards" proves.
const mayNotHideFailure = (step) =>
  step['continue-on-error'] === undefined ||
  (step['continue-on-error'] === true &&
    /^actions\/cache\/save@/.test(String(step.uses ?? '')))
// The only cache values that are off on a dispatch: the condition itself, or a cache name chosen
// only when it holds. A substring match let `${{ NOT_DISPATCH || 'npm' }}` cache on a dispatch.
const DISPATCH_FREE_CACHE = new RegExp(
  `^\\$\\{\\{ ${`${ON_MAIN} && ${NOT_DISPATCH}`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?: && '[a-z]+' \\|\\| '')? \\}\\}$`
)

export const CONSUMER_IF =
  "${{ github.event_name == 'workflow_dispatch' && !cancelled() && !inputs.ipad-evidence && needs.ios-build.result == 'success' }}"
// A dispatch saves no cache, so ios-build hands the scanned client to the consumers of its run as
// this artifact: a tar, since upload-artifact drops the executable bit.
export const CLIENT_ARTIFACT = 'ios-dev-client'
export const CLIENT_DIRECTORY = '${{ runner.temp }}/ios-client'
export const CLIENT_TAR = `${CLIENT_DIRECTORY}/client.tar`
export const CLIENT_PACK =
  'tar -C "$(dirname "$APP")" -cf "$RUNNER_TEMP/ios-client/client.tar" "$(basename "$APP")"'
export const CLIENT_UNPACK =
  'tar -C "$(dirname "$APP")" -xf "$RUNNER_TEMP/ios-client/client.tar"'
const PACK_IF = `\${{ ${ON_DISPATCH} && !inputs.ipad-evidence && !cancelled() && steps.app_scan.outcome == 'success' }}`
const HAND_OFF_IF = `\${{ ${ON_DISPATCH} && !inputs.ipad-evidence && !cancelled() && steps.client_pack.outcome == 'success' }}`
// GitHub-hosted runners stop any job at 360 minutes.
const HOSTED_JOB_LIMIT = 360
// actions/cache 5.1 is the first to handle a read-only cache token cleanly.
const CACHE_ACTION =
  /^actions\/cache\/(restore|save)@v(5\.([1-9]\d*)|([6-9]|\d{2,})\.\d+)(\.\d+)?$/
const keyOutput = '${{ steps.native_key.outputs.key }}'
const pathOutput = '${{ steps.native_key.outputs.path }}'
const restoredKey = '${{ needs.ios-build.outputs.app-key }}'
const restoredPath = '${{ needs.ios-build.outputs.app-path }}'
const needsList = (job) => [job?.needs ?? []].flat()
const evidenceUpload = (step) =>
  step.uses === 'actions/upload-artifact@v4' &&
  step.with?.path === EVIDENCE_PATH &&
  step.if === 'always()' &&
  step.with?.['if-no-files-found'] === 'error'
const clientUpload = (step) =>
  step.uses === 'actions/upload-artifact@v4' &&
  step.if === HAND_OFF_IF &&
  same(step.with, {
    name: CLIENT_ARTIFACT,
    path: CLIENT_TAR,
    'retention-days': 1,
    'if-no-files-found': 'error',
  })
const upgradeUpload = (step) =>
  step.uses === 'actions/upload-artifact@v4' &&
  step.if === UPGRADE_UPLOAD_IF &&
  same(step.with, UPGRADE_ARTIFACT)

const memoryUpload = (step) =>
  step.uses === 'actions/upload-artifact@v4' &&
  step.if === MEMORY_UPLOAD_IF &&
  same(step.with, MEMORY_ARTIFACT)

const watchLaunchUpload = (step) =>
  step.uses === 'actions/upload-artifact@v4' &&
  step.if === WATCH_LAUNCH_UPLOAD_IF &&
  same(step.with, WATCH_LAUNCH_ARTIFACT)

const latestLaunchUpload = (step) =>
  step.uses === 'actions/upload-artifact@v4' &&
  step.if === LATEST_LAUNCH_UPLOAD_IF &&
  same(step.with, LATEST_LAUNCH_ARTIFACT)

const story65Upload = (step) =>
  step.uses === 'actions/upload-artifact@v4' &&
  step.with?.path === STORY65_EVIDENCE_PATH &&
  step.with?.['if-no-files-found'] === 'error' &&
  String(step.if ?? '').includes("steps.story65_evidence.outcome == 'success'")
const liveFontUpload = (step) =>
  step.uses === 'actions/upload-artifact@v4' &&
  step.if === LIVE_FONT_UPLOAD_IF &&
  same(step.with, LIVE_FONT_ARTIFACT)
const STORE_JOB = 'ios-test-store'
const STORE_LEGS = ['upgrade', 'restore']
const STORE_KEYS = [
  'REVENUECAT_TEST_STORE_API_KEY',
  'REVENUECAT_TEST_STORE_SECRET_API_KEY',
]
const STORE_SECRETS = Object.fromEntries(
  STORE_KEYS.map((key) => [key, `\${{ secrets.${key} }}`])
)
const NIGHTLY_STORE_SECRETS = Object.fromEntries(
  STORE_KEYS.map((key) => [
    key,
    `\${{ (github.event_name != 'workflow_dispatch' || !inputs.ipad-evidence) && secrets.${key} || '' }}`,
  ])
)
const storeEvidence = (leg) => `ios-test-store-${leg}/evidence`
const storeUpload = (leg) => (step) =>
  step.uses === 'actions/upload-artifact@v4' &&
  step.if === `\${{ !cancelled() && steps.store_${leg}_scan.outcome == 'success' }}` &&
  same(step.with, {
    name: `ios-test-store-${leg}-\${{ github.run_attempt }}`,
    path: `\${{ runner.temp }}/${storeEvidence(leg)}/`,
    'retention-days': 7,
    'if-no-files-found': 'error',
  })
const clientDownload = (step) =>
  step.uses === 'actions/download-artifact@v4' &&
  step.if === ON_DISPATCH &&
  same(step.with, { name: CLIENT_ARTIFACT, path: CLIENT_DIRECTORY })
// The commands that build a development client; only ios-build runs them.
const CLIENT_BUILD = [
  'run-story68-native.mjs prebuild',
  'run-story68-native.mjs build',
  'native-build-daemons.mjs',
]
const steps = (job) => job?.steps ?? []
const stepIndex = (job, predicate) => steps(job).findIndex(predicate)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const onOf = (workflow) => workflow?.on ?? workflow?.[true]

// IOS-02 and IOS-R2-04: the checks every run keeps. Each entry names the job, how to find the
// step, the one condition it may carry (none means it runs whenever every earlier step passed),
// and the exact lines it must execute: on a line of their own, outside comments, here-documents
// and conditional blocks, with nothing after them that can swallow a failure. Each must exist
// exactly once.
const runs = (command) => (step) => String(step.run ?? '').includes(command)
const INSTALLED = "${{ !cancelled() && steps.install.outcome == 'success' }}"
/** C-16: the client's deployment target against the selected simulator runtime. */
const CLIENT_FITS = [
  'min=$(plutil -extract MinimumOSVersion raw "$APP/Info.plist")',
  'sdk=${CC68_IOS_RUNTIME_VERSION:-$(xcrun --sdk iphonesimulator --show-sdk-version)}',
  'node scripts/ci/native-ios-runtime-fits.mjs "$min" "$sdk"',
]

export const MANDATORY = [
  [
    'ios-build',
    (step) => step.id === 'deadline_controls',
    INSTALLED,
    ['node scripts/ci/node-test-gate.mjs startup-deadline'],
  ],
  [
    'ios-build',
    (step) => step.id === 'native_key',
    INSTALLED,
    ['node scripts/ci/native-build-cache.mjs key --platform ios >> "$GITHUB_OUTPUT"'],
  ],
  [
    'ios-build',
    (step) => step.id === 'app_scan',
    "${{ !cancelled() && steps.native_build.outcome == 'success' }}",
    [`node scripts/ci/native-ios-app-secret-scan.mjs ${IOS_CLIENT} "$CC68_HARNESS_DIR"`],
  ],
  [
    'ios-build',
    (step) => step.id === 'native_save',
    `\${{ ${ON_MAIN} && ${NOT_DISPATCH} && !cancelled() && steps.app_scan.outcome == 'success' }}`,
    [],
  ],
  [
    'ios-build',
    (step) => step.id === 'client_pack',
    PACK_IF,
    ['set -euo pipefail', CLIENT_PACK],
  ],
  [
    'ios-shard',
    runs('native-ios-shards.mjs commands'),
    undefined,
    [
      'commands=$(node scripts/ci/native-ios-shards.mjs commands "$shard")',
      'test -n "$commands"',
      'node scripts/run-story68-native.mjs "$command" --platform ios --device "$device" --shard "$shard"',
    ],
  ],
  [
    'ios-expo-go',
    runs('run-story68-native.mjs expo-go-proof'),
    undefined,
    [
      'node scripts/run-story68-native.mjs expo-go-proof --platform ios --device "$device"',
    ],
  ],
  [
    'ios-expo-go',
    runs('node scripts/ci/node-test-gate.mjs native-harness'),
    INSTALLED,
    [
      'node scripts/ci/node-test-gate.mjs share-card-plugins',
      'node scripts/ci/node-test-gate.mjs native-harness',
      'node scripts/ci/node-test-gate.mjs gradle-mirror',
    ],
  ],
  [
    'ios-expo-go',
    runs('maestro-check-flows.mjs'),
    "${{ !cancelled() && steps.runtime.outcome == 'success' }}",
    ['node scripts/ci/maestro-check-flows.mjs'],
  ],
  [
    'ios-expo-go',
    runs('e2e-share-card/bridge-a11y.mjs'),
    "${{ !cancelled() && steps.runtime.outcome == 'success' && steps.ios_browser.outcome == 'success' }}",
    ['node scripts/e2e-share-card/bridge-a11y.mjs'],
  ],
  [
    'ios-expo-go',
    runs('share-card-header-semantics.sh'),
    '${{ !cancelled() }}',
    ['bash scripts/ci/share-card-header-semantics.sh'],
  ],
  [
    'ios-expo-go',
    runs('swift test --package-path'),
    '${{ !cancelled() }}',
    [
      'set -euo pipefail',
      'swift test --package-path apps/mobile/modules/share-card-photo-save/ios 2>&1 | tee "$RUNNER_TEMP/cc68-png-file-tests.log"',
      'if [ "${count:-0}" -eq 0 ] || [ "${failures:-1}" -ne 0 ]; then echo "::error::swift test ran zero tests or had failures"; exit 1; fi',
    ],
  ],
  [
    'ios-app-build',
    (step) => step.id === 'app_build',
    "${{ !cancelled() && steps.ios_project.outcome == 'success' }}",
    [
      'xcodebuild -workspace "$workspace" -scheme "$scheme" -configuration Release -destination \'generic/platform=iOS Simulator\' -derivedDataPath build CODE_SIGNING_ALLOWED=NO build',
    ],
  ],
  [
    'ios-app-build',
    runs('check-accessibility-focus-builds.sh ios-app'),
    "${{ !cancelled() && steps.app_build.outcome == 'success' }}",
    [
      'bash scripts/ci/check-accessibility-focus-builds.sh ios-app "apps/mobile/ios/build/Build/Products/Release-iphonesimulator/$scheme.app/$scheme" apps/mobile/ios',
    ],
  ],
  [
    'ios-app-build',
    (step) => step.id === 'release_plist',
    "${{ !cancelled() && steps.app_build.outcome == 'success' }}",
    [APP_RELEASE_PLIST],
  ],
  // PR 237 review P1: the prebuild links the probe, so it is as mandatory as the build.
  [LIVE_FONT_JOB, (step) => step.id === 'prebuild', undefined, [LIVE_FONT_PREBUILD]],
  [
    LIVE_FONT_JOB,
    (step) => step.id === 'live_font_build',
    undefined,
    [LIVE_FONT_RELEASE_BUILD],
  ],
  [
    LIVE_FONT_JOB,
    (step) => step.id === 'release_plist',
    LIVE_FONT_PLIST_IF,
    [LIVE_FONT_RELEASE_PLIST],
  ],
  [
    LIVE_FONT_JOB,
    (step) => step.id === 'live_font_install',
    undefined,
    [
      LIVE_FONT_INSTALL,
      'device=$(cat /tmp/cc68-simulator)',
      LIVE_FONT_RECORD_ENVIRONMENT,
    ],
  ],
  [LIVE_FONT_JOB, runs('warm-metro.mjs'), LIVE_FONT_DEBUG_IF, LIVE_FONT_DEBUG_OPEN],
  [LIVE_FONT_JOB, runs('simctl launch'), LIVE_FONT_RELEASE_IF, [LIVE_FONT_RELEASE_OPEN]],
  [
    LIVE_FONT_JOB,
    (step) => step.id === 'signin',
    undefined,
    ['node scripts/run-story68-native.mjs signin --platform ios --device "$device"'],
  ],
  [LIVE_FONT_JOB, (step) => step.id === 'live_font', undefined, [LIVE_FONT_PROOF]],
  [
    LIVE_FONT_JOB,
    (step) => step.id === 'live_font_scan',
    LIVE_FONT_SCAN_IF,
    [LIVE_FONT_SCAN],
  ],
  [UPGRADE_JOB, (step) => step.id === 'upgrade_base', undefined, [UPGRADE_BASE]],
  [UPGRADE_JOB, (step) => step.id === 'candidate_build', undefined, [CANDIDATE_BUILD]],
  [UPGRADE_JOB, (step) => step.id === 'base_checkout', MEMORY_ROUTE, [UPGRADE_CHECKOUT]],
  [UPGRADE_JOB, (step) => step.id === 'upgrade_builds', MEMORY_ROUTE, [UPGRADE_BUILDS]],
  [UPGRADE_JOB, (step) => step.id === 'upgrade_boot', UPGRADE_BOOT_IF, [UPGRADE_BOOT]],
  [UPGRADE_JOB, (step) => step.id === 'upgrade', UPGRADE_USE_IF, [UPGRADE_RUN]],
  [UPGRADE_JOB, (step) => step.id === 'memory_control', MEMORY_ROUTE, [MEMORY_CONTROL]],
  [
    UPGRADE_JOB,
    (step) => step.id === 'memory_candidate_build',
    MEMORY_CANDIDATE_BUILD_IF,
    [MEMORY_CANDIDATE_BUILD],
  ],
  [
    UPGRADE_JOB,
    (step) => step.id === 'memory_boot',
    MEMORY_BOOT_IF,
    [MEMORY_RESET, MEMORY_BOOT],
  ],
  [
    UPGRADE_JOB,
    (step) => step.id === 'upgrade_scan',
    "${{ !cancelled() && (steps.upgrade_preflight.outcome == 'success' || steps.upgrade_preflight.outcome == 'failure') }}",
    [UPGRADE_SCAN],
  ],
  [
    LIVE_FONT_EVIDENCE_JOB,
    runs('ios-live-font-legs.mjs merge'),
    LIVE_FONT_MERGE_IF,
    [LIVE_FONT_MERGE, LIVE_FONT_RESULT],
  ],
  [
    'ios-evidence',
    runs('native-ios-shards.mjs merge'),
    undefined,
    [
      'test "$CC68_SHARD_RESULT" = success',
      SHARD_NEWEST,
      'node scripts/ci/native-ios-shards.mjs merge /tmp/ios-shards',
    ],
  ],
  ...['ios-shard', 'ios-expo-go'].map((job) => [
    job,
    (step) => step.id === 'client_unpack',
    ON_DISPATCH,
    ['set -euo pipefail', CLIENT_UNPACK, 'test -d "$APP"'],
  ]),
  // C-16: on every event, before any flow; a neutralized comparison is a missing one.
  ...['ios-shard', 'ios-expo-go'].map((job) => [
    job,
    (step) => step.id === 'client_fits',
    undefined,
    ['set -euo pipefail', ...CLIENT_FITS],
  ]),
]

/**
 * The lines a shell body executes: continuations joined, comments and blank lines dropped, each
 * marked when it sits inside an if or case block (where a failure may not stop the step).
 */
export function executedLines(run) {
  const lines = []
  const blocks = []
  for (const raw of String(run ?? '')
    .replace(/\s*\\\n\s*/g, ' ')
    .split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    lines.push({ line, conditional: blocks.some((block) => block !== 'loop') })
    if (/^(if|case)\b/.test(line) && !/\b(fi|esac)$/.test(line)) blocks.push('branch')
    else if (/^(for|while|until)\b/.test(line) && !/\bdone$/.test(line))
      blocks.push('loop')
    else if (/^(fi|esac|done)\b/.test(line)) blocks.pop()
    else if (/^\w+\s*\(\)\s*\{?$|^function\b/.test(line)) blocks.push('function')
    else if (line === '}' && blocks.at(-1) === 'function') blocks.pop()
  }
  return lines
}

/** Why a shell body may not execute each required line, or may swallow its failure. */
export function requiredLineProblems(run, required) {
  const lines = executedLines(run)
  const pipefail = lines.findIndex(({ line }) => /^set -[a-z]*o pipefail\b/.test(line))
  const problems = []
  for (const want of required) {
    const index = lines.findIndex(
      ({ line, conditional }) => line === want && !conditional
    )
    if (index < 0) problems.push(`does not execute: ${want}`)
    else if (/(\||&)\s*$/.test(want)) problems.push(`cannot fail its step: ${want}`)
    else if (/[^|]\|[^|]/.test(` ${want} `) && !(pipefail >= 0 && pipefail < index))
      problems.push(`hides a failure in its pipeline: ${want}`)
  }
  return problems
}

/** A condition no run can satisfy, or one that ignores everything before it. */
export function disabledCondition(condition) {
  if (condition === undefined) return false
  if (typeof condition !== 'string') return true
  const body = condition
    .trim()
    .replace(/^\$\{\{\s*/, '')
    .replace(/\s*\}\}$/, '')
    .replace(/'[^']*'/g, "''")
  return (
    body === '' ||
    /(^|[^\w.-])(false|null|0)(?=$|[^\w.-])/.test(body) ||
    /!\s*\(?\s*(always|success)\(\)/.test(body)
  )
}

/**
 * A shell body that cannot fail its step: an ignored status outside a command substitution, a
 * here-document, `set +e`, or a line that is only `true`, `:` or `exit 0`.
 */
export function neutralizedRun(run) {
  let text = String(run ?? '')
  for (let previous = ''; previous !== text; ) {
    previous = text
    text = text.replace(/\$\([^()]*\)/g, '$()')
  }
  return (
    /\|\|\s*(true|:)(?=\s|;|$)/m.test(text) ||
    /<</.test(text) ||
    /\bset\s+\+e\b/.test(text) ||
    /^\s*(true|:|exit 0)\s*$/m.test(text)
  )
}

/** The conjuncts an `if` requires; none when an `||` could satisfy it another way. */
export function requiredConditions(condition) {
  const body = String(condition ?? '')
    .trim()
    .replace(/^\$\{\{\s*/, '')
    .replace(/\s*\}\}$/, '')
  if (!body || body.includes('||')) return []
  return body.split('&&').map((part) => part.trim())
}
const requires = (holder, condition) => requiredConditions(holder?.if).includes(condition)

/** The nightly and dispatch caller: main's nightly run may write the caches; a dispatch saves none. */
function nightlyProblems(nightly, check) {
  const on = onOf(nightly)
  const dispatchInputs = on?.workflow_dispatch?.inputs
  const { description, ...mode } = dispatchInputs?.[IPAD_INPUT] ?? {}
  check(
    same(Object.keys(on ?? {}).sort(), ['schedule', 'workflow_dispatch']) &&
      same(Object.keys(dispatchInputs ?? {}), [IPAD_INPUT]) &&
      typeof description === 'string' &&
      same(mode, IPAD_INPUT_SHAPE),
    'ios-native.yml runs only nightly and on a manual dispatch, with the focused iPad mode off by default'
  )
  const crons = [on?.schedule ?? []].flat().map((entry) => entry?.cron)
  check(
    crons.length === 1 && NIGHTLY.test(String(crons[0])),
    'ios-native needs one nightly schedule: a fixed minute and hour, every day'
  )
  check(
    nightly?.['run-name'] === NIGHTLY_RUN_NAME,
    `ios-native.yml: the run name must be "${NIGHTLY_RUN_NAME}"`
  )
  check(
    same(nightly?.permissions, { contents: 'read' }) &&
      nightly?.['cache-mode'] === undefined &&
      same(nightly?.concurrency, IPAD_CONCURRENCY),
    'ios-native.yml: contents read only, the trusted cache default, and a separate queue for the focused iPad dispatch'
  )
}

/** The nightly caller's one job: the jobs call for github.sha, never the canary. */
function nightlyCallProblems(nightly, check) {
  const jobs = nightly?.jobs ?? {}
  check(
    same(Object.keys(jobs), ['ios-native']),
    'ios-native.yml holds only the jobs call'
  )
  const call = jobs['ios-native']
  check(
    call?.with?.[CANARY_INPUT] === undefined,
    `ios-native.yml never passes ${CANARY_INPUT}: only the canary runs the iOS 26.5 simulator`
  )
  check(
    call?.uses === `./${JOBS_WORKFLOW}` &&
      same(call?.with, {
        sha: NIGHTLY_COMMIT,
        [LATEST_IOS_INPUT]: true,
        [IPAD_INPUT]: IPAD_CALL,
      }) &&
      call?.needs === undefined &&
      call?.if === undefined &&
      call?.['cache-mode'] === undefined &&
      call?.permissions === undefined,
    'ios-native.yml must call the jobs for github.sha on every run'
  )
  check(
    same(call?.secrets, NIGHTLY_STORE_SECRETS),
    'ios-native.yml passes only the two explicit Test Store secrets and clears them for focused iPad dispatch'
  )
}

/**
 * C-16: the canary runs the jobs with the shards and Expo Go on the iOS 26.5 simulator. By hand
 * only, in its own queue, and nothing else in it.
 */
function canaryProblems(canary, check) {
  const on = onOf(canary)
  check(
    same(Object.keys(on ?? {}), ['workflow_dispatch']),
    'ios-native-canary.yml runs by hand only'
  )
  check(
    canary?.['run-name'] === CANARY_RUN_NAME &&
      same(canary?.permissions, { contents: 'read' }) &&
      canary?.['cache-mode'] === undefined &&
      same(canary?.concurrency, CANARY_CONCURRENCY),
    `ios-native-canary.yml: run name "${CANARY_RUN_NAME}", contents: read only, and one queued canary at a time`
  )
  const jobs = canary?.jobs ?? {}
  const call = jobs[CANARY_JOB]
  check(
    same(Object.keys(jobs), [CANARY_JOB]) &&
      same(Object.keys(call ?? {}).sort(), ['uses', 'with']) &&
      call.uses === `./${JOBS_WORKFLOW}` &&
      same(call.with, { sha: NIGHTLY_COMMIT, [CANARY_INPUT]: true }),
    `ios-native-canary.yml: one call of the jobs for github.sha with ${CANARY_INPUT}: true`
  )
}

/** The jobs file: called only, with read-only contents and no cache-mode of its own. */
function jobsFileProblems(jobsFile, check) {
  const on = onOf(jobsFile)
  const inputs = on?.workflow_call?.inputs ?? {}
  check(
    same(Object.keys(on ?? {}), ['workflow_call']) &&
      same(Object.keys(inputs).sort(), [
        CANARY_INPUT,
        IPAD_INPUT,
        LATEST_IOS_INPUT,
        'sha',
      ]) &&
      inputs.sha.required === true &&
      inputs.sha.type === 'string',
    'ios-native-jobs.yml runs only when called, for one required sha'
  )
  reusableModeProblems(inputs, check)
  const jobs = jobsFile?.jobs ?? {}
  testStoreSecretScope(jobsFile, jobs, on?.workflow_call?.secrets, check)
  check(
    same(jobsFile?.permissions, { contents: 'read' }) &&
      Object.values(jobs).every((job) => job?.permissions === undefined),
    'ios-native-jobs.yml: contents: read only, on every job'
  )
  check(
    jobsFile?.['cache-mode'] === undefined &&
      Object.values(jobs).every((job) => job?.['cache-mode'] === undefined),
    'ios-native-jobs.yml declares no cache-mode: each caller sets the access its trigger allows'
  )
  check(
    same(Object.keys(jobs).sort(), [...TEST_JOBS].sort()),
    `ios-native-jobs.yml holds exactly ${TEST_JOBS.join(', ')}`
  )
  for (const name of TEST_JOBS) calledJobProblems(name, jobs[name], check)
}

function reusableModeProblems(inputs, check) {
  const latest = inputs[LATEST_IOS_INPUT]
  check(
    latest?.type === 'boolean' && latest.required === false && latest.default === false,
    'ios-native-jobs.yml: SDK 58 iOS 27 selection is an explicit caller choice'
  )
  const canary = inputs[CANARY_INPUT]
  check(
    canary?.type === 'boolean' && canary.required === false && canary.default === false,
    `ios-native-jobs.yml: ${CANARY_INPUT} is an optional boolean, off unless a caller turns it on`
  )
  const { description, ...focused } = inputs[IPAD_INPUT] ?? {}
  check(
    typeof description === 'string' && same(focused, IPAD_INPUT_SHAPE),
    'ios-native-jobs.yml: the focused iPad mode is an optional boolean, off by default'
  )
}

function namesTestStoreCredential(value) {
  const fields = JSON.stringify(value ?? {})
  return STORE_KEYS.some((key) => fields.includes(key))
}

function testStoreSecretScope(jobsFile, jobs, secrets, check) {
  const storeFields = Object.entries(jobs[STORE_JOB] ?? {}).filter(
    ([key]) => key !== 'steps'
  )
  check(
    same(
      secrets,
      Object.fromEntries(STORE_KEYS.map((key) => [key, { required: false }]))
    ) &&
      !namesTestStoreCredential(jobsFile?.env) &&
      !namesTestStoreCredential(storeFields) &&
      !namesTestStoreCredential(
        Object.entries(jobs).filter(([name]) => name !== STORE_JOB)
      ),
    'ios-native-jobs.yml restricts both Test Store secrets to steps in its dedicated job'
  )
}

/** One called job: its runner, its limit, the commit proof and, on macOS, the Xcode choice. */
function calledJobProblems(name, job, check) {
  check(job?.['runs-on'] === RUNNERS[name], `${name}: ${RUNNERS[name]} runner required`)
  const limit = job?.['timeout-minutes']
  check(
    name === 'ios-build'
      ? limit === CLIENT_TIMEOUT
      : Number.isInteger(limit) && limit > 0 && limit <= HOSTED_JOB_LIMIT,
    `${name}: limit must be fixed for each eligible mode within the hosted job limit`
  )
  commitProblems(name, job, COMMIT, check)
  if (MACOS_JOBS.includes(name)) xcodeProblems(name, job, check)
}

/** IOS-02: each job's first steps check out the commit and run the exact shared proof. */
function commitProblems(name, job, commit, check) {
  const [checkout, proof] = steps(job)
  check(
    checkout?.uses === 'actions/checkout@v4' &&
      checkout.with?.ref === commit &&
      checkout.if === undefined,
    `${name}: check out the commit under test first`
  )
  check(
    proof?.run === PROOF &&
      proof.env?.SHA === commit &&
      Object.keys(proof.env).length === 1 &&
      proof.if === undefined &&
      proof.shell === undefined &&
      proof['working-directory'] === undefined &&
      proof['continue-on-error'] === undefined,
    `${name}: the second step must fail unless HEAD is exactly the commit under test`
  )
}

/**
 * The job's Xcode, chosen by name right after the commit proof, before anything builds: 26.4 or
 * later, or 16.4, whose iOS 18.5 simulator SDK the startup probe boots the runtime of.
 */
function xcodeProblems(name, job, check) {
  const newer = steps(job)[2]
  const compileOnly = name === LEGACY_BUILD_JOB
  if (!compileOnly)
    check(
      newer?.id === 'xcode_latest' &&
        newer.if === '${{ inputs.latest-ios }}' &&
        newer.run === SDK27_SELECTOR &&
        newer.env === undefined,
      `${name}: select the newest installed Xcode 27 and iOS 27 runtime before building`
    )
  const xcode = stepIndex(job, (step) => step.id === 'xcode')
  const row = steps(job)[xcode]
  const run = String(row?.run ?? '')
  const choice = XCODE_CHOICES[name]
  check(
    xcode === (compileOnly ? 2 : 3) &&
      row.if === (compileOnly ? undefined : '${{ !inputs.latest-ios }}') &&
      same(row.env, { XCODE: choice }) &&
      [
        '/Xcode_26.*.app',
        '[ "${BASH_REMATCH[1]}" -ge 4 ]',
        '"$root/Xcode_16.4.app"',
        'sudo xcode-select -s',
        'DEVELOPER_DIR=',
        'xcodebuild -version',
        '16.4:18.5 | 26.4+:26.*) ;;',
      ].every((fragment) => run.includes(fragment)),
    `${name}: select Xcode ${XCODE_LABELS[choice]} by name, right after the commit proof, and require its iOS simulator SDK`
  )
}

/** IOS-02: no step or job is disabled, and every mandatory check runs on its own condition. */
function eligibilityProblems(files, check) {
  for (const [file, workflow] of Object.entries(files))
    for (const [name, job] of Object.entries(workflow?.jobs ?? {})) {
      check(
        !disabledCondition(job?.if),
        `${file} ${name}: the job's condition disables it`
      )
      check(
        job?.['continue-on-error'] === undefined && steps(job).every(mayNotHideFailure),
        `${name}: failures must remain visible`
      )
      for (const step of steps(job))
        check(
          !disabledCondition(step.if),
          `${name}: "${step.name ?? step.id ?? step.uses}" has a condition that disables it`
        )
    }
  mandatoryProblems(files[JOBS_WORKFLOW]?.jobs ?? {}, check)
}

/** IOS-02: each mandatory check exists once, on its one condition, and can fail its job. */
function mandatoryProblems(jobs, check) {
  for (const [name, predicate, condition, required] of MANDATORY) {
    const found = steps(jobs[name]).filter(predicate)
    const [step] = found
    const label = `${name}: "${step?.name ?? step?.id ?? 'a mandatory check'}"`
    check(
      found.length === 1 &&
        step.if === condition &&
        step.shell === undefined &&
        mayNotHideFailure(step) &&
        !neutralizedRun(step.run),
      `${label} must exist once, run on ${condition ?? 'every earlier success'} and fail its job`
    )
    if (found.length === 1)
      for (const problem of requiredLineProblems(step.run, required))
        check(false, `${label} ${problem}`)
  }
}

/** One build, then the four shards and Expo Go in parallel on what it cached or built. */
function shapeProblems(jobs, check) {
  const { 'ios-build': build, 'ios-shard': shard, 'ios-expo-go': expoGo } = jobs
  check(
    build?.needs === undefined && build?.if === BUILD_IF,
    'ios-build starts every dispatch and nothing else: it alone builds the client'
  )
  check(
    jobs['ios-app-build']?.needs === undefined &&
      jobs['ios-app-build']?.if === '${{ !inputs.ipad-evidence }}',
    'ios-app-build runs beside the client build'
  )
  for (const [name, job] of [
    ['ios-shard', shard],
    ['ios-expo-go', expoGo],
  ])
    check(
      same(needsList(job), ['ios-build']) && job?.if === CONSUMER_IF,
      `${name} must need exactly ios-build and run only after it succeeded`
    )
  check(
    same(shard?.strategy?.matrix?.shard, shardsOf('ios')) &&
      shard?.strategy?.['fail-fast'] === false,
    'ios-shard must run every shard of the iOS plan without cancelling a sibling'
  )
  check(
    steps(shard).some((step) => step.run?.includes('native-ios-shards.mjs commands')) &&
      steps(shard).some((step) => step.run?.includes('--shard "$shard"')) &&
      !steps(shard).some((step) => step.run?.includes('expo-go-proof')),
    'ios-shard: every command must receive its shard, and no shard runs the Expo Go proof'
  )
  const evidence = jobs['ios-evidence']
  check(
    same(needsList(evidence), ['ios-shard']) &&
      evidence?.if === NORMAL_SHARD_REPORT_IF &&
      steps(evidence).some((step) =>
        step.run?.includes('test "$CC68_SHARD_RESULT" = success')
      ),
    'ios-evidence must run after any shard result and require every shard’s exact cases'
  )
  check(
    expoGo?.strategy === undefined &&
      steps(expoGo).some((step) =>
        step.run?.includes('--platform ios --device "$device"')
      ),
    'ios-expo-go runs the proof once, on its own simulator, without a shard'
  )
}

/** ios-build keys the client, builds only on a miss and caches only what it scanned. */
function clientProblems(build, check) {
  const rows = steps(build)
  const key = stepIndex(build, (step) => step.id === 'native_key')
  check(
    key >= 0 &&
      rows[key].run ===
        'node scripts/ci/native-build-cache.mjs key --platform ios >> "$GITHUB_OUTPUT"',
    'ios-build: the client must be keyed by scripts/ci/native-build-cache.mjs'
  )
  check(
    build?.outputs?.['app-key'] === keyOutput &&
      build?.outputs?.['app-path'] === pathOutput,
    'ios-build: publish the key and path the shards restore'
  )
  const lookup = stepIndex(
    build,
    (step) => step.id === 'native_cache' && step.with?.['lookup-only'] === true
  )
  const java = stepIndex(build, (step) => step.id === 'java')
  const native = stepIndex(build, (step) =>
    step.run?.includes('run-story68-native.mjs build --platform ios')
  )
  check(
    lookup > key &&
      java > lookup &&
      rows[java]?.if?.includes("steps.native_cache.outputs.cache-hit != 'true'") &&
      native > java &&
      rows[native]?.if?.includes("steps.build_window.outcome == 'success'"),
    'ios-build: build only when the key is not cached'
  )
  // The run's consumers take a dispatch's client from the hand-off below, which only a build makes.
  check(
    lookup >= 0 && requires(rows[lookup], NOT_DISPATCH),
    `ios-build: a dispatch always builds the commit's own client; skip the cache lookup with ${NOT_DISPATCH}`
  )
  const scan = stepIndex(build, (step) => step.id === 'app_scan')
  const save = stepIndex(
    build,
    (step) =>
      String(step.uses).startsWith('actions/cache/save') &&
      step.with?.key === keyOutput &&
      step.with?.path === pathOutput
  )
  check(
    native >= 0 &&
      scan > native &&
      rows[scan].run ===
        `node scripts/ci/native-ios-app-secret-scan.mjs ${IOS_CLIENT} "$CC68_HARNESS_DIR"` &&
      save > scan,
    'ios-build: the client must be secret-scanned before it is cached'
  )
  const proof = stepIndex(
    build,
    (step) =>
      String(step.uses).startsWith('actions/cache/restore') &&
      step.with?.key === keyOutput &&
      step.with?.['lookup-only'] === true &&
      step.with?.['fail-on-cache-miss'] === true
  )
  check(
    proof > save && requires(rows[proof], NOT_DISPATCH),
    `ios-build: prove the saved key exists before the shards need it, except on a dispatch, which saves nothing (${NOT_DISPATCH})`
  )
  handOffProblems(build, scan, check)
}

/** On a dispatch ios-build tars the scanned client and uploads it once for the run's consumers. */
function handOffProblems(build, scan, check) {
  const rows = steps(build)
  const pack = stepIndex(build, (step) => step.id === 'client_pack')
  const handOff = stepIndex(build, clientUpload)
  check(
    scan >= 0 &&
      pack > scan &&
      rows[pack].env?.APP === pathOutput &&
      handOff > pack &&
      rows.filter(clientUpload).length === 1,
    `ios-build: on a dispatch, tar the scanned client and upload it once as ${CLIENT_ARTIFACT}, after the scan, kept for one day`
  )
}

/**
 * The shards and Expo Go install only ios-build's scanned client: from the cache on a merge or a
 * nightly run, from the run's artifact on a dispatch. None builds one, and no artifact carries
 * anything else but closed evidence.
 */
function consumerProblems(jobs, check) {
  for (const name of ['ios-shard', 'ios-expo-go']) {
    const rows = steps(jobs[name])
    const restore = stepIndex(
      jobs[name],
      (step) =>
        String(step.uses).startsWith('actions/cache/restore') &&
        step.with?.key === restoredKey &&
        step.with?.path === restoredPath &&
        step.with?.['fail-on-cache-miss'] === true &&
        step.if === NOT_DISPATCH
    )
    const download = stepIndex(jobs[name], clientDownload)
    const unpack = stepIndex(jobs[name], (step) => step.id === 'client_unpack')
    const flows = stepIndex(jobs[name], (step) =>
      String(step.run ?? '').includes('native-ios-startup-probe.mjs --for-native-flow')
    )
    check(
      restore >= 0 && flows > restore,
      `${name}: restore exactly the key ios-build resolved, fail on a miss, and skip it on a dispatch`
    )
    check(
      download >= 0 &&
        rows.filter(clientDownload).length === 1 &&
        unpack > download &&
        rows[unpack].env?.APP === restoredPath &&
        flows > unpack,
      `${name}: on a dispatch, download ${CLIENT_ARTIFACT} and unpack it at the path ios-build resolved, before the flows`
    )
    // C-16: an Xcode 26 client runs on the macos-15 iOS 18.5 runtime only while its deployment
    // target is at most that runtime, so every consumer checks it, on every event, before a flow.
    const fits = stepIndex(
      jobs[name],
      (step) =>
        step.id === 'client_fits' &&
        step.if === undefined &&
        step.env?.APP === restoredPath &&
        CLIENT_FITS.every((line) => String(step.run ?? '').includes(line))
    )
    check(
      fits > restore && fits > unpack && flows > fits,
      `${name}: check the client's MinimumOSVersion against the simulator runtime, on every event, before the flows`
    )
    check(
      !rows.some((step) =>
        CLIENT_BUILD.some((command) => String(step.run ?? '').includes(command))
      ),
      `${name}: install ios-build's scanned client; never build one in the job`
    )
  }
}

/** The downloads a job may make: the shard reports, the legs' proofs, or the client. */
const allowedDownload = (name, step) =>
  (name === 'ios-evidence' && step.with?.pattern === 'share-card-ios-shard-*') ||
  (name === LIVE_FONT_EVIDENCE_JOB &&
    step.uses === 'actions/download-artifact@v4' &&
    step.if === undefined &&
    same(step.with, LIVE_FONT_LEGS_DOWNLOAD)) ||
  (['ios-shard', 'ios-expo-go'].includes(name) && clientDownload(step)) ||
  (name === UPGRADE_JOB && legacyDownload(step))

const legacyDownload = (step) =>
  step?.id === 'legacy_download' &&
  step.uses === 'actions/download-artifact@v4' &&
  step.if === undefined &&
  same(step.with, LEGACY_DOWNLOAD)

const legacyUpload = (step) =>
  step?.uses === 'actions/upload-artifact@v4' &&
  step.if === "${{ !cancelled() && steps.legacy_build.outcome == 'success' }}" &&
  same(step.with, {
    name: 'ios-legacy-${{ matrix.role }}-${{ github.run_attempt }}',
    path:
      '${{ runner.temp }}/ios-legacy/artifact/app.tar\n' +
      '${{ runner.temp }}/ios-legacy/artifact/receipt.json\n',
    'retention-days': 1,
    'if-no-files-found': 'error',
  })

const ipadUpload = (step) =>
  step?.uses === 'actions/upload-artifact@v4' &&
  step.if === afterIpadStep('ipad_scan') &&
  same(step.with, {
    name: 'ios-ipad-evidence-${{ github.run_attempt }}',
    path: [
      'ios-environment.json',
      'ios-ipad-report.json',
      'ipad-anchor-proof.png',
      'ipad-resized-popover-proof.png',
    ]
      .map((file) => `\${{ runner.temp }}/ios-ipad-evidence/${file}\n`)
      .join(''),
    'retention-days': 7,
    'if-no-files-found': 'error',
  })

/** Artifacts carry closed evidence, the shard reports, and on a dispatch the scanned client. */
/** The uploads a job may make beyond the closed evidence every job uploads. */
const JOB_UPLOADS = {
  'ios-build': [clientUpload, ipadUpload],
  [LIVE_FONT_JOB]: [liveFontUpload],
  [UPGRADE_JOB]: [upgradeUpload, memoryUpload, watchLaunchUpload],
  [LEGACY_BUILD_JOB]: [legacyUpload],
  'ios-app-build': [latestLaunchUpload],
  [STORE_JOB]: STORE_LEGS.map(storeUpload),
  [STORY65_JOB]: [story65Upload],
}

function artifactProblems(jobs, check) {
  for (const [name, job] of Object.entries(jobs))
    for (const step of steps(job)) {
      if (String(step.uses).startsWith('actions/download-artifact'))
        check(
          allowedDownload(name, step),
          `${name}: download only the shard reports or the live font legs' proofs, or on a dispatch the scanned client`
        )
      if (!String(step.uses).startsWith('actions/upload-artifact')) continue
      check(
        evidenceUpload(step) ||
          (JOB_UPLOADS[name] ?? []).some((allowed) => allowed(step)),
        `${name}: upload only closed evidence, always, failing when it is missing, or from ios-build on a dispatch the scanned client, or from ${LIVE_FONT_JOB} the scanned live font proof, or from ${UPGRADE_JOB} the scanned upgrade, memory and watch launch evidence, or from ios-app-build the iOS 16.4 launch evidence, or from ${STORY65_JOB} the scanned Story 6.5 journey results`
      )
    }
}

/** Every job that owns a runtime keeps the harness directory, cleans up and selects its evidence. */
function runtimeProblems(jobs, check) {
  for (const name of [
    'ios-build',
    'ios-shard',
    'ios-expo-go',
    LIVE_FONT_JOB,
    UPGRADE_JOB,
    STORY65_JOB,
  ]) {
    check(
      jobs[name]?.env?.CC68_HARNESS_DIR === HARNESS_DIRECTORY &&
        jobs[name].env.PLAYWRIGHT_SKIP_DB_RESET === 'true',
      `${name}: the harness directory env is required`
    )
    for (const run of [
      'node scripts/e2e-share-card/cleanup.mjs',
      'node scripts/e2e-share-card/public-evidence.mjs',
      'node scripts/ci/native-supabase.mjs stop',
    ])
      check(
        steps(jobs[name]).some((step) => step.if === 'always()' && step.run === run),
        `${name}: ${run} must always run`
      )
    for (const step of steps(jobs[name]))
      for (const line of String(step.run ?? '').split('\n'))
        check(
          !line.includes('run-story68-native.mjs metro') ||
            /run-story68-native\.mjs metro --platform ios(?=\s)/.test(line),
          `${name}: every Metro start must pass --platform ios`
        )
  }
  check(
    steps(jobs['ios-app-build']).some((step) =>
      step.run?.includes('-configuration Release')
    ),
    'ios-app-build: the Release app and its accessibility-focus check are required'
  )
}

/**
 * Story 6.15 AC3: ios-live-font builds the Release test build, installs it on a fresh simulator,
 * signs in through the product UI and runs the driver on every screen; a nonzero exit fails the
 * job, and the proof uploads after its secret scan, kept for a week. It starts with the run, and
 * the canary skips it.
 */
function liveFontProblems(job, check) {
  // CodeRabbit on PR 343: a reviewed volatile residual names the commit its evidence ran on, which
  // the proof accepts only as HEAD or an ancestor of it (live-font-volatile-proof.mjs).
  check(
    steps(job)[0]?.with?.['fetch-depth'] === 0,
    `${LIVE_FONT_JOB}: check out the whole history, so a volatile proof can find the earlier commit its evidence ran on`
  )
  check(
    job?.needs === undefined && job?.if === LIVE_FONT_IF,
    `${LIVE_FONT_JOB}: start with the run, beside the builds, and skip only under the canary (${LIVE_FONT_IF})`
  )
  check(
    same(job?.strategy, LIVE_FONT_STRATEGY) && job?.name === LIVE_FONT_NAME,
    `${LIVE_FONT_JOB}: one leg per screen (${LIVE_FONT_SCREENS.join(', ')}), named by its screen, none cancelling a sibling`
  )
  const at = (predicate) => stepIndex(job, predicate)
  const order = [
    at((step) => step.id === 'prebuild'),
    at((step) => step.id === 'live_font_build'),
    at((step) => step.id === 'live_font_install'),
    at(runs('warm-metro.mjs')),
    at(runs('simctl launch')),
    at((step) => step.id === 'signin'),
    at((step) => step.id === 'live_font'),
    at((step) => step.id === 'live_font_scan'),
    at(liveFontUpload),
    at((step) => step.id === 'release_plist'),
  ]
  check(
    order.every(
      (index, position) => index >= 0 && (position === 0 || index > order[position - 1])
    ),
    `${LIVE_FONT_JOB}: prebuild, build the Release test build, install it, sign in, run the proof, scan it, upload it, then check the Release plist`
  )
  // PR 237 review P1: the body is the one command, so no inline assignment, unset or export can
  // change the variable the step's env sets.
  for (const [label, id, command] of [
    ['prebuild', 'prebuild', LIVE_FONT_PREBUILD],
    ['native build', 'live_font_build', LIVE_FONT_RELEASE_BUILD],
  ]) {
    const row = steps(job).filter((step) => step.id === id)
    check(
      row.length === 1 &&
        same(
          row[0].env,
          id === 'prebuild'
            ? LIVE_FONT_PROBE_ENV
            : { ...LIVE_FONT_PROBE_ENV, ...LIVE_FONT_BUILD_ENV }
        ),
      `${LIVE_FONT_JOB}: the ${label} step must set exactly COUTURE_TEXT_LAYOUT_PROBE: '1', which links the text layout probe the proof reads`
    )
    check(
      row.length === 1 && typeof row[0].run === 'string' && row[0].run.trim() === command,
      `${LIVE_FONT_JOB}: the ${label} step must run exactly \`${command}\` and nothing else`
    )
  }
  check(
    steps(job).filter(liveFontUpload).length === 1,
    `${LIVE_FONT_JOB}: upload the scanned proof once as ${LIVE_FONT_ARTIFACT.name}, kept for ${LIVE_FONT_ARTIFACT['retention-days']} days, failing when it is missing`
  )
  check(
    steps(job).filter((step) => step.id === 'live_font').length === 1 &&
      same(steps(job).find((step) => step.id === 'live_font').env, LIVE_FONT_SCREEN_ENV),
    `${LIVE_FONT_JOB}: the proof step must set exactly SCREEN and BUILD from the leg's matrix`
  )
  // upload-artifact v4 refuses a second artifact of one name in a run, so each leg names its own.
  check(
    steps(job)
      .filter((step) => String(step.uses).startsWith('actions/upload-artifact'))
      .every((step) =>
        String(step.with?.name ?? '').endsWith(
          '-${{ matrix.build }}-${{ matrix.screen }}-${{ github.run_attempt }}'
        )
      ),
    `${LIVE_FONT_JOB}: every upload must name its leg and run attempt`
  )
  check(
    same(
      steps(job).find((row) => row.id === 'live_font_install')?.env,
      LIVE_FONT_BUILD_ENV
    ),
    `${LIVE_FONT_JOB}: install and record the selected build and its booted simulator environment`
  )
  const proof = steps(job).find((step) => step.id === 'live_font')
  const limit = job?.['timeout-minutes']
  check(
    Number.isInteger(proof?.['timeout-minutes']) &&
      Number.isInteger(limit) &&
      proof['timeout-minutes'] < limit,
    `${LIVE_FONT_JOB}: the proof needs its own limit, inside the job's`
  )
  capProblems(LIVE_FONT_JOB, job, check)
  check(
    !steps(job).some((step) =>
      /needs\.ios-build|ios-dev-client|Debug-iphonesimulator/.test(JSON.stringify(step))
    ),
    `${LIVE_FONT_JOB}: test the native app this leg built, never a shared development client`
  )
}

/**
 * Story 6.15b review finding 7 (spec-6-15 D13): ios-upgrade starts with the run and skips the
 * canary, checks out the whole history, finds the previous step before anything else runs,
 * builds both Release test builds, boots a simulator with the previous one, runs the journey,
 * scans its evidence and uploads it only then.
 */
function upgradeProblems(job, check) {
  const route = steps(job).find((step) => step.id === 'upgrade_base')
  check(
    same(job?.strategy, {
      'fail-fast': false,
      matrix: { predecessor: ['sdk57', 'sdk54-direct'] },
    }) &&
      same(route?.env, UPGRADE_ROUTE_ENV) &&
      route?.run?.trim() === UPGRADE_ROUTE_SELECTOR,
    `${UPGRADE_JOB}: resolve both the SDK57 and pinned SDK54 predecessor in separate same-runtime legs`
  )

  const at = (predicate) => stepIndex(job, predicate)
  check(
    same(needsList(job), [LEGACY_BUILD_JOB]) && job?.if === UPGRADE_JOB_IF,
    `${UPGRADE_JOB}: run by hand only, skip under the canary and allow its own artifact after a failed peer compile`
  )
  check(
    steps(job)[0]?.with?.['fetch-depth'] === 0,
    `${UPGRADE_JOB}: check out the whole history, so the previous step can be found`
  )
  const run = steps(job).find((step) => step.id === 'upgrade')
  check(
    same(run?.env, UPGRADE_SHAS) &&
      Number.isInteger(run?.['timeout-minutes']) &&
      steps(job)
        .filter((step) => step.id === 'base_checkout')
        .every((step) => step.env?.UPGRADE_BASE_SHA === UPGRADE_SHAS.UPGRADE_BASE_SHA),
    `${UPGRADE_JOB}: build and record the commit upgrade-base.mjs found, the journey with its own limit`
  )
  const order = [
    at((step) => step.id === 'xcode'),
    at((step) => step.id === 'upgrade_base'),
    at(legacyDownload),
    at((step) => step.id === 'runtime'),
    at((step) => step.id === 'legacy_import'),
    at((step) => step.id === 'candidate_build'),
    at((step) => step.id === 'base_checkout'),
    at((step) => step.id === 'upgrade_builds'),
    at(runs('native-ios-startup-probe.mjs')),
    at((step) => step.id === 'upgrade_preflight'),
    at((step) => step.id === 'upgrade'),
    at((step) => step.id === 'upgrade_scan'),
    at(upgradeUpload),
  ]
  check(
    order.every(
      (index, position) => index >= 0 && (position === 0 || index > order[position - 1])
    ),
    `${UPGRADE_JOB}: prepare the runtime, build the candidate before the predecessor, boot the simulator, run the journey, scan, then upload`
  )
  check(
    steps(job).filter(upgradeUpload).length === 1,
    `${UPGRADE_JOB}: upload the scanned upgrade evidence once as ${UPGRADE_ARTIFACT.name}`
  )
  memoryAndWatchProblems(job, check)
  legacyImportProblems(job, check)
  // CodeRabbit on PR 343: a rerun keeps its run id, and upload-artifact@v4 refuses a name an
  // earlier attempt uploaded, so every upload names its attempt.
  check(
    steps(job)
      .filter((step) => String(step.uses).startsWith('actions/upload-artifact'))
      .every((step) =>
        String(step.with?.name ?? '').endsWith('-${{ github.run_attempt }}')
      ),
    `${UPGRADE_JOB}: every upload must name its run attempt, so a rerun uploads beside the first attempt`
  )
}

function legacyImportProblems(job, check) {
  const rows = steps(job)
  const verify = rows.find((step) => step.id === 'legacy_import')
  const newest = rows.find((step) => step.id === 'legacy_newest')
  const preflight = rows.find((step) => step.id === 'upgrade_preflight')
  check(
    job?.env?.CC68_PUBLIC_FIXTURE_ALIAS === '1' &&
      rows.filter(legacyDownload).length === 1 &&
      newest?.if === undefined &&
      same(newest?.env, { LEGACY_ROLE }) &&
      newest?.run === LEGACY_NEWEST &&
      mayNotHideFailure(newest) &&
      rows.findIndex(legacyDownload) < rows.indexOf(newest) &&
      rows.indexOf(newest) < rows.indexOf(verify) &&
      verify?.if === undefined &&
      same(verify?.env, { LEGACY_ROLE }) &&
      mayNotHideFailure(verify) &&
      requiredLineProblems(verify.run, [
        'input="$RUNNER_TEMP/ios-legacy-import"',
        LEGACY_VERIFY,
      ]).length === 0,
    'ios-upgrade: verify the role-specific Release handoff from the newest attempt of this run before use'
  )
  check(
    preflight?.if === UPGRADE_PREFLIGHT_IF &&
      same(preflight?.env, UPGRADE_ROUTE_ENV) &&
      preflight?.run?.trim() === UPGRADE_PREFLIGHT_RUN &&
      mayNotHideFailure(preflight),
    'ios-upgrade: prove the installed predecessor launches and bind the SDK 54 receipt'
  )
}

function legacyCompilerProblems(job, check) {
  const rows = steps(job)
  const [checkout, , xcode, , node] = rows
  check(
    job?.needs === undefined &&
      job?.if === LIVE_FONT_IF &&
      same(job?.env, { CC68_PUBLIC_FIXTURE_ALIAS: '1' }) &&
      same(job?.strategy, {
        'fail-fast': false,
        matrix: { role: ['sdk55-control', 'sdk54-direct'] },
      }) &&
      same(checkout?.with, {
        ref: COMMIT,
        'fetch-depth': 0,
        'persist-credentials': false,
      }),
    'ios-legacy-build: compile only the two pinned roles, with public context and no persisted checkout token'
  )
  check(
    rows.length === 8 &&
      xcode?.id === 'xcode' &&
      xcode.if === undefined &&
      same(xcode.env, { XCODE: '26.4+' }) &&
      node?.uses === 'actions/setup-node@v4' &&
      same(node.with, { 'node-version-file': '.nvmrc' }) &&
      !rows.some((step) =>
        /secrets\.|simctl (boot|create)|supabase\.mjs start/i.test(JSON.stringify(step))
      ),
    'ios-legacy-build: use Xcode 26 on the compile-only host without simulator or private service setup'
  )
  legacyPublicationProblems(rows, check)
  capProblems(LEGACY_BUILD_JOB, job, check)
}

function legacyPublicationProblems(rows, check) {
  const [, , , , , fixture, build, upload] = rows
  check(
    fixture?.id === 'legacy_fixture' &&
      fixture.if === undefined &&
      fixture.run === LEGACY_FIXTURE &&
      mayNotHideFailure(fixture) &&
      build?.id === 'legacy_build' &&
      build.if === undefined &&
      same(build.env, { LEGACY_ROLE: '${{ matrix.role }}' }) &&
      build.run === LEGACY_COMPILE &&
      mayNotHideFailure(build) &&
      legacyUpload(upload),
    'ios-legacy-build: publish only the scanned app archive and receipt for the exact role and attempt'
  )
}

/**
 * Story 6.15 AC3: ios-live-font-evidence runs after every leg, whatever its result, outside the
 * canary, downloads every leg's proof and fails unless each screen reported itself passing and
 * every leg succeeded.
 */
function liveFontEvidenceProblems(job, check) {
  check(
    same(needsList(job), [LIVE_FONT_JOB]) && job?.if === LIVE_FONT_EVIDENCE_IF,
    `${LIVE_FONT_EVIDENCE_JOB}: run after every ${LIVE_FONT_JOB} leg, on any result, outside the canary (${LIVE_FONT_EVIDENCE_IF})`
  )
  const download = stepIndex(
    job,
    (step) =>
      step.uses === 'actions/download-artifact@v4' &&
      same(step.with, LIVE_FONT_LEGS_DOWNLOAD)
  )
  const merge = stepIndex(job, runs('ios-live-font-legs.mjs merge'))
  const exactHead = steps(job).find((step) => step.id === 'exact_head')
  const merger = steps(job)[merge]
  check(
    download >= 0 &&
      merge > download &&
      exactHead?.name === 'Stop unless HEAD is the commit under test' &&
      same(merger.env, LIVE_FONT_RESULT_ENV),
    `${LIVE_FONT_EVIDENCE_JOB}: download every leg's proof, then merge them with the legs' result in CC68_LIVE_FONT_RESULT`
  )
}

/**
 * Story 8.8 AC1: ios-story65 starts with the run and skips under the canary, builds the Story 6.5
 * client, starts the community worker beside the API, and runs every journey through the
 * journeys script on its own simulator, which it always deletes.
 */
function story65Problems(job, check) {
  capProblems(STORY65_JOB, job, check)
  check(
    job?.needs === undefined && job?.if === STORY65_IF,
    `${STORY65_JOB}: run by hand only, never under the canary (${STORY65_IF})`
  )
  const runs = steps(job).map((step) => String(step.run ?? ''))
  const at = (fragment) => runs.findIndex((run) => run.includes(fragment))
  const order = [
    at('node scripts/e2e-share-card/prepare.mjs'),
    at('node scripts/ci/story65-native-journeys.mjs build-env'),
    at('node scripts/run-story68-native.mjs build --platform ios'),
    // The cold bundle builds before the simulator boots, on the quiet host (Story 8.8 CI run).
    at('node scripts/e2e-share-card/warm-metro.mjs --platform ios'),
    // The backend outranks the simulator, so it must be running and raised before the boot.
    at('node scripts/ci/prioritize-services.mjs'),
    at('node scripts/ci/story65-native-journeys.mjs simulator'),
    at(STORY65_JOURNEYS),
  ]
  check(
    order.every((index, i) => index >= 0 && (i === 0 || index >= order[i - 1])),
    `${STORY65_JOB}: prepare the runtime, write the Story 6.5 build environment before Metro, build the client, build its bundle, give the backend the CPU first, boot its simulator, then run ${STORY65_JOURNEYS}`
  )
  const runtime = runs[at('story65-native-journeys.mjs build-env')] ?? ''
  check(
    runtime.indexOf('build-env') < runtime.indexOf('run-story68-native.mjs metro') &&
      runtime.includes('node scripts/ci/story65-native-journeys.mjs worker'),
    `${STORY65_JOB}: Metro starts after the Story 6.5 build environment, beside the community worker`
  )
  check(
    steps(job).some(
      (step) =>
        step.if === 'always()' &&
        step.run === 'node scripts/ci/story65-native-journeys.mjs simulator-delete'
    ),
    `${STORY65_JOB}: always delete the job's own simulator`
  )
  const scan = steps(job).find((step) => step.id === 'story65_evidence')
  check(
    String(scan?.run ?? '').includes(
      'node scripts/ci/story65-native-journeys.mjs evidence --platform ios'
    ) && String(scan?.run ?? '').includes(STORY65_EVIDENCE_SCAN),
    `${STORY65_JOB}: select the case results and run the secret scan on them before the upload`
  )
}

/** Where a step can run: only on a dispatch, never on one, or either. */
function dispatchReach(job, step) {
  return {
    dispatchOnly: requires(job, ON_DISPATCH) || requires(step, ON_DISPATCH),
    neverDispatch: requires(job, NOT_DISPATCH) || requires(step, NOT_DISPATCH),
  }
}

/**
 * IOS-01 behind the enforced read-only token: no save step a dispatch can reach, cache actions new
 * enough to honor read-only access, exact restores, and no local action or setup cache on a
 * dispatch.
 */
function cacheStepProblems(name, job, step, check) {
  const uses = String(step.uses ?? '')
  const label = `${name}: "${step.name ?? uses}"`
  const reach = dispatchReach(job, step)
  check(
    !/^actions\/cache@/.test(uses),
    `${label}: a combined actions/cache step saves after any run; restore and save apart`
  )
  if (uses.startsWith('actions/cache/')) {
    check(
      CACHE_ACTION.test(uses),
      `${label}: use actions/cache 5.1 or later, which handles read-only access`
    )
    check(
      step.with?.['restore-keys'] === undefined,
      `${label}: no restore-keys on any cache step`
    )
    if (uses.startsWith('actions/cache/save'))
      check(
        reach.neverDispatch,
        `${label} is reachable from a dispatch: guard it with ${NOT_DISPATCH}`
      )
    else
      check(
        /^\$\{\{ (steps\.[\w-]+\.outputs\.[\w-]+|needs\.ios-build\.outputs\.app-key) \}\}$/.test(
          String(step.with?.key ?? '')
        ),
        `${label}: restore only exact keys from a step output`
      )
  }
  if (uses.startsWith('./'))
    check(
      reach.neverDispatch,
      `${label}: a local action runs the dispatched commit's own code; skip it on a dispatch`
    )
  if (/^actions\/setup-/.test(uses)) {
    const cache = step.with?.cache
    check(
      (cache === undefined && !uses.startsWith('actions/setup-go')) ||
        reach.neverDispatch ||
        DISPATCH_FREE_CACHE.test(String(cache)) ||
        // Story CC-8.15: a cache that is off is off on a dispatch too.
        cache === false,
      `${label}: ${uses.split('@')[0].split('/')[1]} caches on a dispatch; set its cache from ${NOT_DISPATCH}`
    )
  }
}

/** Every rule the iOS native workflows keep; an empty list means they keep them all. */
/**
 * Story 6.15c (learning path Step 119): ios-upgrade's job limit covers its step limits (review L3),
 * the paired watch launch follows the memory run (review H1, CX-08), and the Release memory run
 * follows the journey, scanned before its one upload (T11, spec-6-15 D12).
 */
function memoryAndWatchProblems(job, check) {
  const at = (predicate) => stepIndex(job, predicate)
  // Review L3: every capped step can use its whole limit and the job still ends on its own.
  capProblems(UPGRADE_JOB, job, check)
  // Review H1 (CX-08): the paired watch launch after the memory run, on the job's iPhone.
  const sync = steps(job).find((step) => step.id === 'watch_launch')
  // CodeRabbit (PR 350): each command must execute, unconditionally, and fail its step.
  const executes = (step, run) =>
    step !== undefined &&
    requiredLineProblems(step.run, ['device=$(cat /tmp/cc68-simulator)', run]).length ===
      0 &&
    !neutralizedRun(step.run)
  check(
    sync?.if === WATCH_LAUNCH_IF &&
      Number.isInteger(sync?.['timeout-minutes']) &&
      executes(sync, WATCH_LAUNCH_RUN) &&
      at((step) => step.id === 'watch_launch') > at(memoryUpload),
    `${UPGRADE_JOB}: start the Release watch app on a paired watch after the memory run, whatever it measured, with its own limit`
  )
  const syncScan = steps(job).find((step) => step.id === 'watch_launch_scan')
  const syncOrder = [
    at((step) => step.id === 'watch_launch'),
    at((step) => step.id === 'watch_launch_scan'),
    at(watchLaunchUpload),
  ]
  check(
    syncScan?.if === WATCH_LAUNCH_SCAN_IF &&
      syncScan?.run === WATCH_LAUNCH_SCAN &&
      steps(job).filter(watchLaunchUpload).length === 1 &&
      syncOrder.every(
        (index, position) =>
          index >= 0 && (position === 0 || index > syncOrder[position - 1])
      ),
    `${UPGRADE_JOB}: scan the watch launch evidence, then upload it once as ${WATCH_LAUNCH_ARTIFACT.name}`
  )
  // Story 6.15c T11 (spec-6-15 D12): the Release memory run after the journey, whatever the
  // journey found, its evidence scanned before its one upload.
  memoryCandidateBuildProblems(job, check)
  const preflight = steps(job).find((step) => step.id === 'memory_preflight')
  memoryPreflightProblems(preflight, executes, check)
  const memory = steps(job).find((step) => step.id === 'memory')
  check(
    memory?.if === MEMORY_IF &&
      same(memory?.env, MEMORY_SHAS) &&
      Number.isInteger(memory?.['timeout-minutes']) &&
      memory['timeout-minutes'] < job['timeout-minutes'] &&
      executes(memory, MEMORY_RUN),
    `${UPGRADE_JOB}: measure Release memory on the simulator after the builds succeed, with its own limit`
  )
  const memoryScan = steps(job).find((step) => step.id === 'memory_scan')
  check(
    memoryScan?.if === MEMORY_SCAN_IF && memoryScan?.run === MEMORY_SCAN,
    `${UPGRADE_JOB}: scan the memory evidence before it uploads`
  )
  const boot = steps(job).find((step) => step.id === 'memory_boot')
  const bootLines = executedLines(boot?.run)
    .filter(({ conditional }) => !conditional)
    .map(({ line }) => line)
  check(
    bootLines.indexOf(MEMORY_RESET) >= 0 &&
      bootLines.indexOf(MEMORY_RESET) < bootLines.indexOf(MEMORY_BOOT),
    `${UPGRADE_JOB}: clean up the retention simulator before booting the SDK 55 memory control`
  )
  const memoryOrder = [
    at(upgradeUpload),
    at((step) => step === boot),
    at((step) => step === preflight),
    at((step) => step.id === 'memory'),
    at((step) => step.id === 'memory_scan'),
    at(memoryUpload),
  ]
  check(
    steps(job).filter(memoryUpload).length === 1 &&
      memoryOrder.every(
        (index, position) =>
          index >= 0 && (position === 0 || index > memoryOrder[position - 1])
      ),
    `${UPGRADE_JOB}: after the upgrade evidence, measure memory, scan, then upload it once as ${MEMORY_ARTIFACT.name}`
  )
}

function memoryCandidateBuildProblems(job, check) {
  const at = (predicate) => stepIndex(job, predicate)
  const candidateBuild = at((step) => step.id === 'memory_candidate_build')
  const candidateLimit = steps(job)[candidateBuild]?.['timeout-minutes']
  check(
    Number.isInteger(candidateLimit) &&
      candidateLimit > 0 &&
      candidateBuild > at((step) => step.id === 'upgrade_builds') &&
      candidateBuild < at((step) => step.id === 'build_services_stop'),
    `${UPGRADE_JOB}: build the separate Release memory candidate before stopping build services`
  )
}

function memoryPreflightProblems(preflight, executes, check) {
  check(
    preflight?.if === MEMORY_PREFLIGHT_IF &&
      Number.isInteger(preflight?.['timeout-minutes']) &&
      executes(preflight, MEMORY_PREFLIGHT),
    `${UPGRADE_JOB}: preflight both Release apps on the same selected iOS 27 simulator`
  )
}

/** Review L3: the job limit exceeds the sum of its step limits, each counted as if all ran out. */
function capProblems(name, job, check) {
  const capped = steps(job).reduce((sum, step) => sum + (step['timeout-minutes'] ?? 0), 0)
  check(
    capped < job?.['timeout-minutes'],
    `${name}: the job limit must exceed the sum of its step limits (${capped} minutes)`
  )
}

/**
 * Story 6.15c AC2 (decision 5, review H1): ios-app-build launches its production Release app on
 * the selected iOS 27 simulator after the build, with Maestro installed first and its own limit.
 */
function appBuildSetupProblems(job, check) {
  const at = (predicate) => stepIndex(job, predicate)
  const appBuildChain = ['node', 'deps', 'ios_project', 'app_build']
  const rows = appBuildChain.map((id) => steps(job).find((step) => step.id === id))
  const setupIf =
    "${{ !cancelled() && steps.exact_head.outcome == 'success' && " +
    "((inputs.latest-ios && steps.xcode_latest.outcome == 'success') || " +
    "(!inputs.latest-ios && steps.xcode.outcome == 'success')) }}"
  check(
    steps(job)[1]?.id === 'exact_head' &&
      rows[0]?.if === setupIf &&
      at((step) => step.id === 'node') > at((step) => step.id === 'xcode') &&
      appBuildChain
        .slice(1)
        .every(
          (id, index) =>
            rows[index + 1]?.if ===
              `\${{ !cancelled() && steps.${appBuildChain[index]}.outcome == 'success' }}` &&
            at((step) => step.id === id) > at((step) => step.id === appBuildChain[index])
        ),
    'ios-app-build: require the exact HEAD and the selected toolchain before the app setup chain'
  )
}

function latestLaunchProblems(job, check) {
  const at = (predicate) => stepIndex(job, predicate)
  appBuildSetupProblems(job, check)
  const latest = steps(job).find((step) => step.id === 'latest_ios')
  const maestro = steps(job).find((step) => step.id === 'compat_maestro')
  check(
    maestro?.run === 'node scripts/maestro-install.mjs' &&
      maestro.if ===
        "${{ github.event_name == 'workflow_dispatch' && !cancelled() && inputs.latest-ios && steps.app_build.outcome == 'success' }}" &&
      latest?.run === LATEST_IOS_RUN &&
      latest.if ===
        "${{ github.event_name == 'workflow_dispatch' && !cancelled() && inputs.latest-ios && steps.compat_maestro.outcome == 'success' }}" &&
      Number.isInteger(latest['timeout-minutes']) &&
      at((step) => step.id === 'compat_maestro') <
        at((step) => step.id === 'latest_ios') &&
      at((step) => step.id === 'app_build') <
        at((step) => step.id === 'compat_maestro') &&
      !steps(job).some((step) => /min-launch/.test(step.run ?? '')),
    'ios-app-build: launch the Release app on the latest iOS after the build, by hand only, with Maestro installed first'
  )
  check(
    steps(job).filter(latestLaunchUpload).length === 1 &&
      at(latestLaunchUpload) > at((step) => step.id === 'latest_ios'),
    `ios-app-build: upload the Release launch evidence once, as ${LATEST_LAUNCH_ARTIFACT.name}`
  )
  capProblems('ios-app-build', job, check)
}

function testStoreLegProblems(job, leg, check) {
  const rows = steps(job)
  const action = rows.find((step) => step.id === `store_${leg}`)
  const scan = rows.find((step) => step.id === `store_${leg}_scan`)
  const upload = rows.find(storeUpload(leg))
  const report = `"$RUNNER_TEMP/${storeEvidence(leg)}"`
  const restore = leg === 'restore'
  const expectedEnv = {
    ...(!restore && { UPGRADE_BASE_SHA: '${{ steps.store_base.outputs.sha }}' }),
    UPGRADE_HEAD_SHA: '${{ steps.store_base.outputs.head }}',
  }
  check(
    action?.if ===
      (restore
        ? "${{ !cancelled() && steps.store_simulator.outcome == 'success' && steps.store_secrets.outcome == 'success' && steps.store_ready.outcome == 'success' }}"
        : undefined) &&
      same(action?.env, expectedEnv) &&
      action?.run ===
        'device=$(cat /tmp/cc68-simulator)\n' +
          `node scripts/ci/ios-sdk27-environment.mjs record "$device" ${report}\n` +
          `node scripts/ci/ios-test-store-legs.mjs ${leg} "$device"\n` &&
      mayNotHideFailure(action),
    `ios-test-store: run the exact ${leg} journey on the owned latest-runtime simulator`
  )
  check(
    scan?.run ===
      `node scripts/check-artifact-secrets.mjs --reject-jwt --names ${STORE_KEYS.join(',')} ${report}` &&
      scan.if ===
        `\${{ !cancelled() && (steps.store_${leg}.outcome == 'success' || steps.store_${leg}.outcome == 'failure') }}` &&
      same(scan.env, STORE_SECRETS) &&
      mayNotHideFailure(scan) &&
      rows.indexOf(action) > rows.findIndex((row) => row.id === 'store_simulator') &&
      rows.indexOf(scan) > rows.indexOf(action) &&
      rows.indexOf(upload) > rows.indexOf(scan),
    `ios-test-store: scan the ${leg} evidence before uploading it`
  )
}

function testStoreProblems(job, check) {
  const rows = steps(job)
  const withSecrets = rows.filter(namesTestStoreCredential)
  check(
    job?.if === LIVE_FONT_IF &&
      job.needs === undefined &&
      job.strategy === undefined &&
      rows[0]?.with?.['fetch-depth'] === 0,
    'ios-test-store: run by hand only on the latest runtime and checkout the exact predecessor history'
  )
  check(
    same(
      withSecrets.map((step) => step.id),
      [
        'store_keys',
        'store_api',
        'store_secrets',
        'store_upgrade_scan',
        'store_restore_scan',
      ]
    ) &&
      same(withSecrets[0]?.env, STORE_SECRETS) &&
      withSecrets[0]?.run === 'node scripts/ci/test-store-ci-keys.mjs check' &&
      withSecrets[1]?.env?.REVENUECAT_SECRET_API_KEY === STORE_SECRETS[STORE_KEYS[1]] &&
      same(withSecrets[2]?.env, STORE_SECRETS) &&
      withSecrets[2]?.run ===
        'node scripts/ci/test-store-ci-keys.mjs write "$RUNNER_TEMP/test-store.env"',
    'ios-test-store: scope the keys to validation, the local API, the private file and scans'
  )
  const requiredSteps = [
    ['store_base', 'node scripts/ci/upgrade-base.mjs >> "$GITHUB_OUTPUT"'],
    ['store_base_build', 'node scripts/ci/upgrade-builds.mjs ios-test-store-base'],
    [
      'store_candidate_build',
      'node scripts/ci/upgrade-builds.mjs ios-test-store-candidate',
    ],
    [
      'store_simulator',
      'node scripts/ci/native-ios-startup-probe.mjs --for-native-flow --boot-only',
    ],
  ]
  let previous = 3
  for (const [id, command] of requiredSteps) {
    const index = rows.findIndex((step) => step.id === id)
    const row = rows[index]
    check(
      index > previous &&
        row?.if === undefined &&
        mayNotHideFailure(row) &&
        requiredLineProblems(row.run, [command]).length === 0,
      `ios-test-store: require ordered ${id} before the journeys`
    )
    previous = index
  }
  for (const leg of STORE_LEGS) testStoreLegProblems(job, leg, check)
  check(
    rows.findIndex((step) => step.id === 'store_restore') >
      rows.findIndex((step) => step.id === 'store_upgrade'),
    'ios-test-store: purchase before restore on the same simulator'
  )
  capProblems(STORE_JOB, job, check)
}

function ipadEvidenceProblems(build, check) {
  const rows = steps(build)
  const at = (id) => rows.findIndex((step) => step.id === id)
  for (const id of ['prebuild', 'native_build'])
    check(
      same(rows[at(id)]?.env, IPAD_PROBE_ENV),
      `ios-build: ${id} enables the native layout probe only for the focused iPad client`
    )
  for (const [id, prerequisite, commands] of IPAD_JOB_STEPS) {
    const row = rows[at(id)]
    check(
      row?.if === afterIpadStep(prerequisite) &&
        at(id) > at(prerequisite) &&
        !neutralizedRun(row.run) &&
        requiredLineProblems(row.run, commands).length === 0,
      `ios-build: ${id} runs only in focused iPad mode after ${prerequisite}`
    )
  }
  const upload = rows.findIndex(ipadUpload)
  check(
    upload > at('ipad_scan') &&
      rows.some(
        (row) =>
          row.if === '${{ always() && inputs.ipad-evidence }}' && row.run === IPAD_CLEANUP
      ),
    'ios-build: upload only the four scanned iPad files and always clean up the owned simulator'
  )
}

export function iosNativeProblems(files) {
  const problems = []
  const check = (ok, message) => {
    if (!ok) problems.push(message)
  }
  const jobsFile = files[JOBS_WORKFLOW] ?? {}
  const jobs = jobsFile.jobs ?? {}
  for (const file of WORKFLOW_FILES) {
    const on = onOf(files[file])
    check(
      on && !('pull_request' in on) && !('pull_request_target' in on),
      `${file} never runs on a pull request: no macOS job runs on a pull request or gates a merge`
    )
  }
  nightlyProblems(files[NIGHTLY_WORKFLOW], check)
  nightlyCallProblems(files[NIGHTLY_WORKFLOW], check)
  canaryProblems(files[CANARY_WORKFLOW], check)
  jobsFileProblems(jobsFile, check)
  eligibilityProblems(files, check)
  shapeProblems(jobs, check)
  clientProblems(jobs['ios-build'], check)
  ipadEvidenceProblems(jobs['ios-build'], check)
  consumerProblems(jobs, check)
  artifactProblems(jobs, check)
  runtimeProblems(jobs, check)
  liveFontProblems(jobs[LIVE_FONT_JOB], check)
  upgradeProblems(jobs[UPGRADE_JOB], check)
  legacyCompilerProblems(jobs[LEGACY_BUILD_JOB], check)
  latestLaunchProblems(jobs['ios-app-build'], check)
  testStoreProblems(jobs[STORE_JOB], check)
  liveFontEvidenceProblems(jobs[LIVE_FONT_EVIDENCE_JOB], check)
  story65Problems(jobs[STORY65_JOB], check)
  for (const [name, job] of Object.entries(jobs))
    for (const step of steps(job)) cacheStepProblems(name, job, step, check)
  return problems
}

/** The three workflows, parsed, by file name. */
export function readWorkflows(read = (file) => fs.readFileSync(file, 'utf8')) {
  return Object.fromEntries(WORKFLOW_FILES.map((file) => [file, parse(read(file))]))
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  const files = readWorkflows()
  const problems = [...iosNativeProblems(files), ...helperProblems(files)]
  if (problems.length) {
    console.error(problems.join('\n'))
    process.exitCode = 1
  } else console.log('The iOS native workflows keep every iOS guard.')
}
