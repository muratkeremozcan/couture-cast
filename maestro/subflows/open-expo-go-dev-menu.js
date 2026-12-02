// Learning path Step 117: Epic 8 closeout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-117-epic-8-closeout
// Ask the runner to open Expo Go's developer menu over adb (the menu key), so
// close-expo-go-sheet.yaml can switch the floating Tools button off without tapping
// it. See scripts/lib/expo-go-link-endpoint.mjs.
const response = http.post(MAESTRO_EXPO_GO_OPEN_URL.replace(/\/open$/, '/dev-menu'), {
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ device: MAESTRO_DEVICE_UDID }),
})
if (response.status !== 200)
  throw new Error(
    `Expo Go developer menu endpoint answered ${response.status}: ${response.body}`
  )
