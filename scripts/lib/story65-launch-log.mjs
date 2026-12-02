// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c: since the SDK 55 merge a cold Android notification tap in the Story 6.5 lane lands
// on the dev launcher home, and its artifact held no device log to say why. scripts/run-story65-
// native.mjs keeps the launch path of `adb logcat -d -v threadtime` beside each tap case's
// evidence, which a public repository uploads. Only the tag column decides (review L1): the dev
// launcher, the activity manager, crashes and expo-notifications. A ReactNativeJS line, whatever
// its message says, never passes, so no value the app's JavaScript logs reaches the upload.
const THREADTIME = /^\S+\s+\S+\s+\d+\s+\d+\s+([VDIWEF])\s+(.+?)\s*:\s/
const LAUNCH_TAGS =
  /^(?:DevLauncher\w*|ExpoDevLauncher\w*|ActivityTaskManager|ActivityManager|AndroidRuntime|expo-notifications|ExpoNotifications\w*|NotificationForwarder\w*|ReactHost\w*|ReactInstance\w*)$/

/** The launch-path lines of a `logcat -v threadtime` dump; AndroidRuntime only at error level. */
export function launchLogLines(dump) {
  return String(dump ?? '')
    .split('\n')
    .filter((line) => {
      const match = THREADTIME.exec(line)
      if (!match) return false
      const [, level, tag] = match
      if (!LAUNCH_TAGS.test(tag)) return false
      return tag !== 'AndroidRuntime' || level === 'E'
    })
}
