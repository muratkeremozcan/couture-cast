// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c: LogBox is hidden only in a development bundle that a Maestro run built
// (EXPO_PUBLIC_E2E_LOGBOX=off); every other bundle keeps it.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { ignoreAllLogs } = vi.hoisted(() => ({ ignoreAllLogs: vi.fn() }))
vi.mock('react-native', () => ({ LogBox: { ignoreAllLogs } }))

import { silenceLogBoxForE2e } from './e2e-logbox'

describe('silenceLogBoxForE2e', () => {
  beforeEach(() => ignoreAllLogs.mockClear())

  it('hides LogBox in a development bundle built for a Maestro run', () => {
    expect(silenceLogBoxForE2e('off', true)).toBe(true)
    expect(ignoreAllLogs).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('keeps LogBox when the run did not ask for it', () => {
    expect(silenceLogBoxForE2e(undefined, true)).toBe(false)
    expect(silenceLogBoxForE2e('on', true)).toBe(false)
    expect(silenceLogBoxForE2e('', true)).toBe(false)
    expect(ignoreAllLogs).not.toHaveBeenCalled()
  })

  it('never acts in a release bundle, whatever the flag', () => {
    expect(silenceLogBoxForE2e('off', false)).toBe(false)
    expect(ignoreAllLogs).not.toHaveBeenCalled()
  })
})
