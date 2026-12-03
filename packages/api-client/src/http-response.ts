// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c follow-up: SDK 56 installs expo/fetch as React Native's global fetch. Its
// FetchResponse implements the Response members but does not extend the global Response class,
// so `value instanceof Response` is false for every answer the app receives. A new Google account's
// 401 profile check then read as a transient failure, and sign-in reported "temporarily
// unavailable" (android-native run 46996907526, Google sign-in leg). An HTTP answer is recognised
// by its members instead.

/** Whether `value` is an HTTP response, whichever fetch made it (WHATWG, undici or expo/fetch). */
export function isHttpResponse(value: unknown): value is Response {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<Record<'status' | 'ok' | 'json' | 'clone', unknown>>
  return (
    typeof candidate.status === 'number' &&
    typeof candidate.ok === 'boolean' &&
    typeof candidate.json === 'function' &&
    typeof candidate.clone === 'function'
  )
}

/** The HTTP response an error carries (`ResponseError` and friends keep it as `response`). */
export function errorResponse(error: unknown): Response | undefined {
  if (!error || typeof error !== 'object' || !('response' in error)) return undefined
  const { response } = error as { response: unknown }
  return isHttpResponse(response) ? response : undefined
}
