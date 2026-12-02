// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Expo's own FormData patch and expo/fetch multipart encoder, from the installed `expo` package,
// for specs that must encode a body exactly as the SDK 56 global fetch does on a device. Expo
// ships them only as TypeScript sources that do not type-check against this app's DOM lib, so
// the types come from expo-winter-fetch.d.ts and tsc never reads the sources.
export { installFormDataPatch } from 'expo/src/winter/FormData'
export { convertFormDataAsync } from 'expo/src/winter/fetch/convertFormData'
