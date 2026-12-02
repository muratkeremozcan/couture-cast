// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
// Story 8.8 review M7: the store application keeps Expo's hosted push token even when a build
// carries the Story 6.5 fixtures flag on iOS in a development bundle. Its own file because
// browser-mode vitest pins one expo-application mock per file.
import { expect, it, vi } from 'vitest'

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }))
vi.mock('expo-constants', () => ({
  default: { expoConfig: { extra: { story65NativeFixtures: true } } },
}))
vi.mock('expo-application', () => ({ applicationId: 'com.couturecast' }))

import { story65LocalPushToken } from './native-notification-local-token'

it('keeps the store application on the hosted path even with the fixtures flag on', async () => {
  await expect(
    story65LocalPushToken('6f1c2b0a-1d2e-4f3a-9b8c-7d6e5f4a3b2c')
  ).resolves.toBeNull()
})
