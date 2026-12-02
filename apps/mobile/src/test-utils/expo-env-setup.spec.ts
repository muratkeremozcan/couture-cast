// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b AC4 in the browser: what vitest.expo-env.setup.ts installs is really in place
// when a suite runs on the installed SDK. scripts/lib/mobile-vitest-expo-setup.test.mjs checks
// the same internals from the files, and that the console guard still matches Expo's warning.
import Constants, { ExecutionEnvironment } from 'expo-constants'
import { describe, expect, it } from 'vitest'
// eslint-disable-next-line import/no-unresolved -- resolved by the vitest.config.ts alias
import webExponentConstants from 'expo-constants/exponent-constants-web'

type ExpoGlobal = { EventEmitter?: unknown; modules: Record<string, unknown> }

describe('Expo web setup in browser suites (6.15b AC4)', () => {
  it('installs the Expo web global from the dangerous-internal polyfill', () => {
    const expo = (globalThis as { expo?: ExpoGlobal }).expo
    expect(expo).toBeDefined()
    expect(typeof expo?.EventEmitter).toBe('function')
  })

  it('registers the web constants module under the native name', () => {
    const expo = (globalThis as { expo?: ExpoGlobal }).expo
    expect(webExponentConstants).toBeTruthy()
    expect(expo?.modules.ExponentConstants).toBe(webExponentConstants)
  })

  // Loading expo-constants without its module logs the warning the suite-wide console guard
  // (vitest.setup.ts) fails on, so this file loading at all is the guard's negative case.
  it('lets expo-constants load with its constants', () => {
    expect(Object.values(ExecutionEnvironment)).toContain(Constants.executionEnvironment)
  })
})
