// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c: Expo Go 56 shows React Native's LogBox warning toast over the bottom of the screen;
// Expo Go 55 never showed it for the same warnings (the Expo Go background task notice, the widget
// module notice). The toast sits over the lowest content and just above the tab bar, so a Maestro
// tap there opens the full-screen warning inspector and every later tap lands on it (PR 350,
// mobile e2e shard 9). scripts/run-maestro.mjs starts Metro with EXPO_PUBLIC_E2E_LOGBOX=off, and in
// a development bundle that hides the toasts. console output still reaches Metro, whose log every
// failed flow saves. A release bundle never reads the flag.
import { LogBox } from 'react-native'

/** Hides LogBox in a development bundle built for a Maestro run. True when it did. */
export function silenceLogBoxForE2e(
  setting: string | undefined = process.env.EXPO_PUBLIC_E2E_LOGBOX,
  development: boolean = __DEV__
): boolean {
  if (!development || setting !== 'off') return false
  LogBox.ignoreAllLogs(true)
  return true
}

silenceLogBoxForE2e()
