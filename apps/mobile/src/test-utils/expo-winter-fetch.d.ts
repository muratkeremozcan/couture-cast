// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
/** Patches a React Native FormData class the way Expo's runtime does on a device. */
export function installFormDataPatch(formData: typeof FormData): unknown
/** expo/fetch's multipart encoder: throws on a part it cannot read through `bytes()`. */
export function convertFormDataAsync(
  formData: FormData,
  boundary?: string
): Promise<{ body: Uint8Array; boundary: string }>
