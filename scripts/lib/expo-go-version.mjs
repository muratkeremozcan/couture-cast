// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
//
// The one Expo Go release the Maestro lanes install and expect. Expo Go runs a single SDK, so its
// major must equal the app's `expo` major; scripts/lib/expo-go-version.test.mjs fails an SDK step
// that moves `expo` without moving this pin (story 6.15 TEA-05).
// 58.0.6 is the newest SDK 58 release with an Android APK.
export const EXPO_GO_VERSION = '58.0.6'

// The SDK the iOS simulator client is downloaded for (Expo's downloader takes an SDK version,
// major.0.0), from the same pin, so iOS and Android Expo Go move together with each SDK step.
export const EXPO_GO_SDK_VERSION = `${EXPO_GO_VERSION.split('.')[0]}.0.0`

export function expoGoApkUrl(version = EXPO_GO_VERSION) {
  return `https://github.com/expo/expo-go-releases/releases/download/Expo-Go-${version}/Expo-Go-${version}.apk`
}
