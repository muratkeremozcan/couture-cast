import { ACCOUNT_DELETION_FLOWS } from './native-account-deletion.mjs'

/** Maestro process budget for flows whose declared waits stay well under it. */
export const DEFAULT_FLOW_TIMEOUT_MS = 120_000
// Slowest single `when: visible` check in CI run 40599341508 (API36 open-app.yaml,
// sequence 23): 5996 ms. Each condition check is budgeted at 6 s.
export const CONDITION_CHECK_MS = 6_000
// Maestro CLI start plus driver handshake before the first command.
export const FLOW_STARTUP_MS = 30_000
// 25% over the computed worst case absorbs a slower host than the one measured.
export const FLOW_TIMEOUT_MARGIN = 1.25

/**
 * open-app.yaml, per attempt: 10 s + 60 s + 30 s of declared waits and 17 condition
 * checks (the Android not-responding dialog guard at the start and again before the tab
 * wait, 3 dev-client checks, then 4 back-navigation checks repeated 3 times: Navigate
 * up, BackButton, comments-close and the iOS localized back label).
 * maxRetries 3 allows 4 attempts.
 */
export const OPEN_APP_WORST_CASE_MS =
  FLOW_STARTUP_MS + 4 * (100_000 + 17 * CONDITION_CHECK_MS)

/**
 * expo-go-open.yaml, the iOS Expo Go proof opener, on a fresh simulator and a fresh Expo Go. Five
 * waits run once each, in order: the iOS open prompt (30 s, optional), the prompt leaving after the
 * Open tap (15 s, optional), the prompt gone after the one guarded second tap (15 s, named), the
 * Home header that shows once the project has loaded (180 s, named) and the tab bar after the
 * developer-menu sheet is dismissed (30 s, named). A wait that Maestro ran a second time returned
 * in 0.4 s in run 41019906459, so no wait sits in a `retry` or `repeat`. Each `when` check costs
 * 0.3 to 0.6 s when absent (run 41019906459) and up to 7.4 s in run 40992501585, budgeted at 8 s;
 * there are two, one per open-prompt tap. Each of the three taps (the open prompt, the second tap
 * on it when the first was lost as in run 41244230213, and the sheet backdrop) is budgeted at 4 s.
 * open-app.yaml, which this replaces for Expo Go, declares 100 s of waits per attempt and was pinned
 * to 120 s on iOS: the Maestro process was killed before it could name a failure.
 */
export const EXPO_GO_OPEN_FLOW = 'maestro/story68/expo-go-open.yaml'
export const EXPO_GO_OPEN_WAITS_MS = Object.freeze([
  30_000, 15_000, 15_000, 180_000, 30_000,
])
export const EXPO_GO_CONDITION_CHECK_MS = 8_000
export const EXPO_GO_CONDITION_CHECKS = 2
export const EXPO_GO_TAP_MS = 4_000
export const EXPO_GO_TAPS = 3
export const EXPO_GO_OPEN_WORST_CASE_MS =
  FLOW_STARTUP_MS +
  EXPO_GO_OPEN_WAITS_MS.reduce((total, wait) => total + wait, 0) +
  EXPO_GO_CONDITION_CHECKS * EXPO_GO_CONDITION_CHECK_MS +
  EXPO_GO_TAPS * EXPO_GO_TAP_MS

/**
 * open-post.yaml waits for Community (10 s), the feed (20 s), the selected photo (6 s),
 * its title (12 s), detail (15 s), the Share control scroll (30 s) and preview (20 s). Three
 * feed-state checks and the iOS scroll restore (12 s) precede the walk. Each Next
 * iteration budgets a guard and tap.
 * Three app and platform checks select the one title search without charging the others; the iOS
 * search ends with a lift.
 * Each Share attempt budgets two title guards, the iOS lift and a 5 s composer wait.
 */
const OPEN_POST_TIMEOUT_MS = 362_500
const OPEN_POST_NEXT_ATTEMPTS = 2
const OPEN_POST_TITLE_APP_CHECKS = 3
const OPEN_POST_TITLE_LIFTS = 1
export const OPEN_POST_TAP_ATTEMPTS = 3
export const OPEN_POST_PRESS_WAIT_MS = 5_000
// The attempt guard, the lift swipe and the guard before the tap each cost one budgeted step.
export const OPEN_POST_ATTEMPT_STEPS = 3
export const OPEN_POST_WORST_CASE_MS =
  FLOW_STARTUP_MS +
  113_000 +
  12_000 +
  (3 + OPEN_POST_NEXT_ATTEMPTS * 2 + OPEN_POST_TITLE_APP_CHECKS + OPEN_POST_TITLE_LIFTS) *
    CONDITION_CHECK_MS +
  OPEN_POST_TAP_ATTEMPTS *
    (OPEN_POST_PRESS_WAIT_MS + OPEN_POST_ATTEMPT_STEPS * CONDITION_CHECK_MS)

/**
 * The guarded watermark taps (watermark.yaml, release-watermark-off.yaml). Each tap sits in a
 * retry of maxRetries 3 (4 attempts); an attempt is the guard's condition check, the 8 s wait for
 * the switch to flip and that wait's poll. A test reads both flows and keeps these numbers equal to
 * what they declare.
 */
export const WATERMARK_TAP_ATTEMPTS = 4
export const WATERMARK_ATTEMPT_MS = 8_000 + 2 * CONDITION_CHECK_MS
// watermark.yaml: two guarded taps, three 20 s preview waits and four asserts.
export const WATERMARK_WORST_CASE_MS =
  FLOW_STARTUP_MS +
  2 * WATERMARK_TAP_ATTEMPTS * WATERMARK_ATTEMPT_MS +
  3 * 20_000 +
  4 * CONDITION_CHECK_MS
// release-watermark-off.yaml: one guarded tap and one 20 s render wait.
export const RELEASE_WATERMARK_OFF_WORST_CASE_MS =
  FLOW_STARTUP_MS + WATERMARK_TAP_ATTEMPTS * WATERMARK_ATTEMPT_MS + 20_000

/**
 * tap-save.yaml, which the Save flows run for their first Save tap: a retry of maxRetries 3 (4
 * attempts). An attempt is the guard (its two condition checks), the 8 s wait for what a received
 * press shows and that wait's poll. The calling flow's own steps keep the default budget; a test
 * reads the subflow and keeps these numbers equal to what it declares.
 */
export const SAVE_TAP_ATTEMPTS = 4
export const SAVE_TAP_ATTEMPT_MS = 2 * CONDITION_CHECK_MS + 8_000 + CONDITION_CHECK_MS
export const SAVE_TAP_WORST_CASE_MS = SAVE_TAP_ATTEMPTS * SAVE_TAP_ATTEMPT_MS
export const SAVE_TAP_FLOWS = [
  'maestro/story68/permanent.yaml',
  'maestro/story68/save.yaml',
  'maestro/story68/denied.yaml',
  'maestro/story68/failure.yaml',
  'maestro/story68/precommit-cancel.yaml',
  'maestro/story68/pending.yaml',
]
const saveTapTimeoutMs = Math.ceil(
  (DEFAULT_FLOW_TIMEOUT_MS + SAVE_TAP_WORST_CASE_MS) * FLOW_TIMEOUT_MARGIN
)

/**
 * signin-request.yaml presses Send inside a retry of maxRetries 3 (4 attempts) shaped like
 * tap-save.yaml: the guard (its two condition checks), the 8 s wait for the sign-in status (the
 * code-sent or a failure message) and that wait's poll. Before it, nightly run 44532964440 shard 3
 * waited 20 s for "code sent" after one Send tap that no code request followed. The flow's own
 * steps keep the default budget; a test reads the flow and keeps these numbers equal to what it
 * declares.
 */
export const SIGNIN_REQUEST_FLOW = 'maestro/story65/signin-request.yaml'
export const SEND_CODE_TAP_ATTEMPTS = 4
export const SEND_CODE_TAP_ATTEMPT_MS =
  2 * CONDITION_CHECK_MS + 8_000 + CONDITION_CHECK_MS
export const SEND_CODE_TAP_WORST_CASE_MS =
  SEND_CODE_TAP_ATTEMPTS * SEND_CODE_TAP_ATTEMPT_MS

/**
 * community-draft-background-ios.yaml taps the photo picker's opener inside a retry of maxRetries 3
 * (4 attempts). An attempt is the guard (its two condition checks), the four commands the guard
 * runs (two swipes to the sheet's top, the animation wait, the tap), the 8 s wait for the picker's
 * Cancel and that wait's poll. The flow's other steps are budgeted at one condition check each plus
 * their declared waits. A test reads the flow and keeps these numbers at or above what it declares.
 */
export const PICK_IMAGE_TAP_ATTEMPTS = 4
export const PICK_IMAGE_GUARDED_STEPS = 4
export const PICK_IMAGE_TAP_ATTEMPT_MS =
  (2 + PICK_IMAGE_GUARDED_STEPS + 1) * CONDITION_CHECK_MS + 8_000
export const PICK_IMAGE_TAP_WORST_CASE_MS =
  PICK_IMAGE_TAP_ATTEMPTS * PICK_IMAGE_TAP_ATTEMPT_MS
// Story CC-7.11 D13: a dirty draft asks before X drops it, so the opening clean-up and the
// closing step each answer Discard: a nested guard and tap (2 checks) and a 5 s wait and tap.
export const PICK_IMAGE_OTHER_STEPS_MS = 140_000
export const PICK_IMAGE_FLOW = 'maestro/story68/community-draft-background-ios.yaml'

/**
 * wait-notification-settings.yaml waits for the member's notification controls or fails when the
 * Try again button shows. Its repeat count only bounds a stuck screen and must equal `times` in
 * that flow (a test reads it). Each turn is a 1 s wait plus two condition checks (the Try again
 * guard and the loop condition), each budgeted at the slowest observed check.
 */
export const WAIT_SETTINGS_TURNS = 60
export const WAIT_SETTINGS_TURN_MS = 1_000 + 2 * CONDITION_CHECK_MS
export const WAIT_SETTINGS_WORST_CASE_MS = WAIT_SETTINGS_TURNS * WAIT_SETTINGS_TURN_MS
export const WAIT_SETTINGS_FLOWS = [
  'maestro/story65/signin-verify.yaml',
  'maestro/story65/notification-settings-loaded.yaml',
  'maestro/story65/session-restore.yaml',
]
// The flow's own steps keep the default budget; the subflow adds its declared worst case.
const waitSettingsTimeoutMs = Math.ceil(
  (DEFAULT_FLOW_TIMEOUT_MS + WAIT_SETTINGS_WORST_CASE_MS) * FLOW_TIMEOUT_MARGIN
)

/**
 * set-locale.yaml: the Settings tab opener (up to 4 attempts of a tap and a 15 s wait), the
 * 15 s scroll to the language button and the closing settle wait, then the guarded language
 * tap. Each tap attempt is the guard check, the tap, a 6 s wait for the target to read disabled
 * (the press landed or the change started), a 15 s wait for a different language button to read
 * enabled (the change finished: every button is disabled while it runs) and a 6 s wait for the
 * target to read disabled again (it stayed selected; a rollback enables it); maxRetries 3
 * allows 4 attempts.
 */
export const SET_LOCALE_FLOW = 'maestro/story65/set-locale.yaml'
export const SET_LOCALE_TAP_ATTEMPTS = 4
export const SET_LOCALE_SETTLE_WAIT_MS = 15_000
export const SET_LOCALE_TAP_ATTEMPT_MS =
  3 * CONDITION_CHECK_MS + SET_LOCALE_SETTLE_WAIT_MS + 2_000
export const SET_LOCALE_TAP_WORST_CASE_MS =
  SET_LOCALE_TAP_ATTEMPTS * SET_LOCALE_TAP_ATTEMPT_MS
// The closing Back press has its own guard and 5 s destination wait on each attempt.
export const SET_LOCALE_BACK_ATTEMPTS = 3
export const SET_LOCALE_BACK_WAIT_MS = 5_000
export const SET_LOCALE_OTHER_STEPS_MS =
  4 * 17_000 +
  3 * 15_000 +
  2_000 +
  SET_LOCALE_BACK_ATTEMPTS * (CONDITION_CHECK_MS + 2_000 + SET_LOCALE_BACK_WAIT_MS)

/**
 * tap-share.yaml, which every Story 6.9 fixture outcome flow runs for its one Share tap: the
 * precondition that the outcome copy is not yet on screen, the scroll that brings Share into view
 * (10 s and its poll) and the settle wait, then a retry of maxRetries 3 (4 attempts) shaped like
 * tap-save.yaml: the guard (its two condition checks), the 8 s wait for what a received press shows
 * and that wait's poll. share-sheet.yaml (Android only) runs the same scroll and retry against the
 * chooser, then dismisses it: Back and the 10 s wait for the chooser to leave plus its poll. A test
 * reads both flows and keeps these numbers equal to what they declare.
 */
export const SHARE_TAP_SCROLL_MS = 10_000 + 3 * CONDITION_CHECK_MS
export const SHARE_TAP_ATTEMPTS = 4
export const SHARE_TAP_ATTEMPT_MS = 2 * CONDITION_CHECK_MS + 8_000 + CONDITION_CHECK_MS
export const SHARE_TAP_WORST_CASE_MS =
  SHARE_TAP_SCROLL_MS + SHARE_TAP_ATTEMPTS * SHARE_TAP_ATTEMPT_MS
export const SHARE_SHEET_DISMISS_WAIT_MS = 10_000
export const SHARE_SHEET_DISMISS_MS = SHARE_SHEET_DISMISS_WAIT_MS + 5 * CONDITION_CHECK_MS
export const SHARE_TAP_FLOWS = Object.freeze([
  'maestro/story68/share-completed.yaml',
  'maestro/story68/share-chosen.yaml',
  'maestro/story68/share-closed.yaml',
  'maestro/story68/share-not-confirmed.yaml',
  'maestro/story68/share-failed.yaml',
  'maestro/story68/share-unavailable.yaml',
  'maestro/story68/share-other.yaml',
])
export const SHARE_SHEET_FLOW = 'maestro/story68/share-sheet.yaml'
// The edited chooser scrolls and waits for visibility four times. Its picker search allows
// three swipes with a condition check before each and one final check, then taps the receiver.
export const SHARE_COVERED_FLOW = 'maestro/story68/share-covered-community-android.yaml'
export const SHARE_COVERED_WORST_CASE_MS =
  FLOW_STARTUP_MS + 56_000 + (4 + 4 + 2) * CONDITION_CHECK_MS + 3 * 400
const shareTapTimeoutMs = Math.ceil(
  (DEFAULT_FLOW_TIMEOUT_MS + SHARE_TAP_WORST_CASE_MS) * FLOW_TIMEOUT_MARGIN
)
const shareSheetTimeoutMs = Math.ceil(
  (DEFAULT_FLOW_TIMEOUT_MS + SHARE_TAP_WORST_CASE_MS + SHARE_SHEET_DISMISS_MS) *
    FLOW_TIMEOUT_MARGIN
)

/**
 * What the Story 6.9 `share-sheet` command may add to the lane that runs it. On Android that lane
 * is android36-interaction, which runs share-sheet alone: the rapid watermark, TalkBack and
 * fallback focus proofs moved to android36-controls and the Release font proof to
 * android36-release-font. On main run 41352898854 the emulator boot, install, open and signin
 * before share-sheet took 7 min, leaving 23 min of the lane's 30 min journey_timeout. CI builds
 * the share-receive APKs before the journey starts, outside this budget.
 * On iOS share-sheet runs in shard 4, after permission-baseline and six locales: from the
 * measured parts in native-matrix-shards.mjs that shard takes 30 min 42 s without share-sheet,
 * leaving 39 min 18 s of its 70 min job.
 */
export const ANDROID_SHARE_LANE_BASE_MS = 7 * 60_000
export const IOS_SHARE_LANE_BASE_MS = 30 * 60_000 + 42_000
export const SHARE_SHEET_LANE_HEADROOM_MS = Object.freeze({
  android: 23 * 60_000,
  ios: 39 * 60_000 + 18_000,
})
/**
 * Expected cost of one Maestro flow in the share-sheet command, hierarchy reads between flows
 * included, from the same run: Android rapid-watermark ran its 6 flows in 126 s and iOS shard 1 ran
 * its last 29 matrix flows in 630 s, both about 21 s a flow, budgeted at 30 s. A Save proof adds
 * the runner's extract step (20 s). The native test is a module build plus its run: the Android
 * a11y step (androidTest build, install, TalkBack and instrumentation) took 3 min 48 s; the iOS
 * XCUITest build-for-testing and run are budgeted at 6 min.
 */
export const SHARE_SHEET_FLOW_ESTIMATE_MS = 30_000
export const SHARE_SHEET_EXTRACT_ESTIMATE_MS = 20_000
export const SHARE_SHEET_NATIVE_TEST_ESTIMATE_MS = Object.freeze({
  android: 4 * 60_000,
  ios: 6 * 60_000,
})

/**
 * The flows that bring the outfit card opener into view and open the share card sheet. On iOS
 * position-outfit-open.yaml returns Home to offset 0: three swipes, a settle wait, a guarded scroll
 * (its `when` check, the 30 s scroll and its poll, the lift swipe and a second settle wait) and the
 * clear-of-tab-bar assertion. `waitForAnimationToEnd` is capped at 15 s and returns at its cap
 * (open-outfit.yaml took 15.6 s on it in nightly run 44298434117 shard 4), so each counts 15 s.
 * The Android branch (two 30 s scrolls, their polls and one settle wait) costs less. Nightly run
 * 44298434117 shard 4 killed open-outfit.yaml at the 120 s default after its last command passed:
 * the subflow alone declares 102 s.
 *
 * tap-outfit-open.yaml then taps the opener inside a retry of maxRetries 3 (4 attempts) shaped like
 * tap-save.yaml: the guard (its two condition checks), the 8 s wait for the sheet title and that
 * wait's poll. Tests read both subflows and keep these numbers equal to what they declare.
 */
export const WAIT_FOR_ANIMATION_CAP_MS = 15_000
export const OUTFIT_OPEN_POSITION_WAITS_MS = 30_000 + 2 * WAIT_FOR_ANIMATION_CAP_MS
export const OUTFIT_OPEN_POSITION_STEPS = 7
export const OUTFIT_OPEN_POSITION_WORST_CASE_MS =
  OUTFIT_OPEN_POSITION_WAITS_MS + OUTFIT_OPEN_POSITION_STEPS * CONDITION_CHECK_MS
export const OUTFIT_OPEN_TAP_ATTEMPTS = 4
export const OUTFIT_OPEN_TAP_ATTEMPT_MS =
  2 * CONDITION_CHECK_MS + 8_000 + CONDITION_CHECK_MS
export const OUTFIT_OPEN_TAP_WORST_CASE_MS =
  OUTFIT_OPEN_TAP_ATTEMPTS * OUTFIT_OPEN_TAP_ATTEMPT_MS
// The flows that tap the opener through tap-outfit-open.yaml.
export const OUTFIT_OPEN_FLOWS = Object.freeze([
  'maestro/story68/open-outfit.yaml',
  'maestro/story68/preparing-cancel.yaml',
  'maestro/story68/expo-go-unavailable.yaml',
  'maestro/story68/release-open-outfit.yaml',
])
// rapid-ready-outfit.yaml positions the opener and leaves the tap to rapid-watermark-held.yaml.
export const OUTFIT_POSITION_ONLY_FLOWS = Object.freeze([
  'maestro/story68/rapid-ready-outfit.yaml',
])
const outfitPositionTimeoutMs = Math.ceil(
  (DEFAULT_FLOW_TIMEOUT_MS + OUTFIT_OPEN_POSITION_WORST_CASE_MS) * FLOW_TIMEOUT_MARGIN
)
const outfitOpenTimeoutMs = Math.ceil(
  (DEFAULT_FLOW_TIMEOUT_MS +
    OUTFIT_OPEN_POSITION_WORST_CASE_MS +
    OUTFIT_OPEN_TAP_WORST_CASE_MS) *
    FLOW_TIMEOUT_MARGIN
)

/**
 * The account deletion journey (Story 8.17, scripts/lib/native-account-deletion.mjs). Its longest
 * flow, request-code.yaml, declares 4 Settings openings of 17 s and 125 s of waits; 13 steps cost
 * a condition check each.
 */
const accountDeletionTimeoutMs = Math.ceil(
  (FLOW_STARTUP_MS + 4 * 17_000 + 125_000 + 13 * CONDITION_CHECK_MS) * FLOW_TIMEOUT_MARGIN
)

const flowTimeouts = {
  ...Object.fromEntries(
    ACCOUNT_DELETION_FLOWS.map((flow) => [flow, accountDeletionTimeoutMs])
  ),
  ...Object.fromEntries(
    OUTFIT_POSITION_ONLY_FLOWS.map((flow) => [flow, outfitPositionTimeoutMs])
  ),
  ...Object.fromEntries(OUTFIT_OPEN_FLOWS.map((flow) => [flow, outfitOpenTimeoutMs])),
  ...Object.fromEntries(SAVE_TAP_FLOWS.map((flow) => [flow, saveTapTimeoutMs])),
  [SIGNIN_REQUEST_FLOW]: Math.ceil(
    (DEFAULT_FLOW_TIMEOUT_MS + SEND_CODE_TAP_WORST_CASE_MS) * FLOW_TIMEOUT_MARGIN
  ),
  ...Object.fromEntries(SHARE_TAP_FLOWS.map((flow) => [flow, shareTapTimeoutMs])),
  [SHARE_SHEET_FLOW]: shareSheetTimeoutMs,
  [SHARE_COVERED_FLOW]: Math.ceil(SHARE_COVERED_WORST_CASE_MS * FLOW_TIMEOUT_MARGIN),
  ...Object.fromEntries(WAIT_SETTINGS_FLOWS.map((flow) => [flow, waitSettingsTimeoutMs])),
  [SET_LOCALE_FLOW]: Math.ceil(
    (FLOW_STARTUP_MS + SET_LOCALE_OTHER_STEPS_MS + SET_LOCALE_TAP_WORST_CASE_MS) *
      FLOW_TIMEOUT_MARGIN
  ),
  [PICK_IMAGE_FLOW]: Math.ceil(
    (FLOW_STARTUP_MS + PICK_IMAGE_OTHER_STEPS_MS + PICK_IMAGE_TAP_WORST_CASE_MS) *
      FLOW_TIMEOUT_MARGIN
  ),
  'maestro/story65/open-app.yaml': Math.ceil(
    OPEN_APP_WORST_CASE_MS * FLOW_TIMEOUT_MARGIN
  ),
  [EXPO_GO_OPEN_FLOW]: Math.ceil(EXPO_GO_OPEN_WORST_CASE_MS * FLOW_TIMEOUT_MARGIN),
  'maestro/story68/open-post.yaml': OPEN_POST_TIMEOUT_MS,
  'maestro/story68/watermark.yaml': Math.ceil(
    WATERMARK_WORST_CASE_MS * FLOW_TIMEOUT_MARGIN
  ),
  'maestro/story68/release-watermark-off.yaml': Math.ceil(
    RELEASE_WATERMARK_OFF_WORST_CASE_MS * FLOW_TIMEOUT_MARGIN
  ),
}

export function flowTimeoutMs(flow) {
  return flowTimeouts[flow] ?? DEFAULT_FLOW_TIMEOUT_MS
}
