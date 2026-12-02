// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
// Story 8.8 review M7: only the isolated Story 6.5 iOS debug build binds a local push token, so
// its CI journey needs neither APNs nor Expo's hosted token service. Every other build (the
// store app, Expo Go, the Story 6.8 build, Android) must keep the hosted path: a local token
// there would bind a device that can never receive a push.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  os: 'ios',
  extra: { story65NativeFixtures: true } as Record<string, unknown> | undefined,
}))

vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return state.os
    },
  },
}))
vi.mock('expo-constants', () => ({
  default: {
    get expoConfig() {
      return { extra: state.extra }
    },
  },
}))

// Browser-mode vitest pins a mocked module for the whole file, so the other application ids
// are covered in native-notification-local-token-gating.test.ts.
vi.mock('expo-application', () => ({ applicationId: 'com.couturecast.story65' }))

import {
  story65LocalPushToken,
  story65LocalPushTokenValue,
} from './native-notification-local-token'

const INSTALLATION = '6f1c2b0a-1d2e-4f3a-9b8c-7d6e5f4a3b2c'

beforeEach(() => {
  state.os = 'ios'
  state.extra = { story65NativeFixtures: true }
})

describe('story65LocalPushToken', () => {
  it('gives the isolated Story 6.5 iOS debug build its local token', async () => {
    await expect(story65LocalPushToken(INSTALLATION)).resolves.toBe(
      `ExponentPushToken[story65-local-${INSTALLATION}]`
    )
  })

  it('keeps Android on the hosted path', async () => {
    state.os = 'android'
    await expect(story65LocalPushToken(INSTALLATION)).resolves.toBeNull()
  })

  it.each([
    ['no extra', undefined],
    ['the flag missing', {}],
    ['the flag a truthy string', { story65NativeFixtures: 'true' }],
    ['the Story 6.8 fixtures only', { story68NativeFixtures: true }],
  ])('keeps the hosted path with %s', async (_name, extra) => {
    state.extra = extra
    await expect(story65LocalPushToken(INSTALLATION)).resolves.toBeNull()
  })
})

describe('story65LocalPushTokenValue', () => {
  it('keeps only token-safe characters of the installation id', () => {
    expect(story65LocalPushTokenValue('ab]c[d e/f')).toBe(
      'ExponentPushToken[story65-local-abcdef]'
    )
  })

  it('refuses an id with nothing token-safe in it', () => {
    expect(() => story65LocalPushTokenValue('')).toThrow(/installation id/)
    expect(() => story65LocalPushTokenValue('[]/ ')).toThrow(/installation id/)
  })
})
