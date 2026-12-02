// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// The adb a device script calls. The Android SDK a GitHub-hosted Linux runner installs sits under
// ANDROID_HOME (android-actions/setup-android also sets ANDROID_SDK_ROOT). The live font proof
// named only the macOS default below, which a Linux runner lacks, so it reads them first for the
// android-live-font legs of android-native.yml.
import fs from 'node:fs'
import path from 'node:path'

/** ANDROID_HOME's, then ANDROID_SDK_ROOT's adb when it exists, else the macOS SDK default. */
export function androidAdbBinary({ env = process.env, exists = fs.existsSync } = {}) {
  for (const sdk of [env.ANDROID_HOME, env.ANDROID_SDK_ROOT]) {
    if (!sdk) continue
    const candidate = path.join(sdk, 'platform-tools', 'adb')
    if (exists(candidate)) return candidate
  }
  return path.join(env.HOME ?? '', 'Library/Android/sdk/platform-tools/adb')
}
