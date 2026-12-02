// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
// Story 8.8 AC1: the isolated Story 6.5 iOS build's local push token. The notification journeys
// assert that granting permission binds the member's device, and in CI that binding must not
// depend on APNs registration or Expo's hosted token service, which a loopback runtime cannot
// reach. The OS permission prompt stays real; only the token the binding carries is local. Any
// other build (production, Expo Go, the Story 6.8 build, Android) gets null and keeps the hosted
// path.
import Constants from 'expo-constants'
import { Platform } from 'react-native'

export const STORY65_APPLICATION_ID = 'com.couturecast.story65'

/** The Expo-format token the binding carries, derived from this installation's id. */
export function story65LocalPushTokenValue(installationId: string): string {
  const id = installationId.replace(/[^A-Za-z0-9_-]/g, '')
  if (!id) throw new Error('installation id required')
  return `ExponentPushToken[story65-local-${id}]`
}

/**
 * The local token when this is the isolated Story 6.5 debug build on iOS, else null: the build
 * flag app.config.ts sets only for STORY65_NATIVE_TEST_BUILD, a development bundle, and the
 * Story 6.5 application id, all three.
 */
export async function story65LocalPushToken(
  installationId: string
): Promise<string | null> {
  if (!__DEV__ || Platform.OS !== 'ios') return null
  const extra: unknown = Constants.expoConfig?.extra
  const fixtures =
    extra && typeof extra === 'object' && 'story65NativeFixtures' in extra
      ? extra.story65NativeFixtures === true
      : false
  if (!fixtures) return null
  const application = await import('expo-application')
  if (application.applicationId !== STORY65_APPLICATION_ID) return null
  return story65LocalPushTokenValue(installationId)
}
