// Learning path Step 8: Shared analytics contracts and event tracking.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-8-shared-analytics-contracts-and-event-tracking
// Learning path Step 49: Native platform sharing.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-49-native-platform-sharing
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
import { describe, expect, it, vi } from 'vitest'

/**
 * This module decides its configuration once, at import time, and Vitest browser
 * mode has no working module-registry reset. So this spec pins the state a build
 * without analytics credentials lands in: the exact case where analytics must
 * degrade to a disabled client instead of breaking the app.
 */
const bootstrap = vi.hoisted(() => {
  const warnings: unknown[][] = []
  const notices: unknown[][] = []
  const constructions: { apiKey: string; options: Record<string, unknown> }[] = []
  const originalWarn = console.warn
  const originalInfo = console.info
  console.warn = (...args: unknown[]) => {
    warnings.push(args)
  }
  console.info = (...args: unknown[]) => {
    notices.push(args)
  }
  return {
    warnings,
    notices,
    constructions,
    restoreConsole: () => {
      console.warn = originalWarn
      console.info = originalInfo
    },
  }
})

vi.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: null },
}))

vi.mock('posthog-react-native', () => {
  class FakePostHog {
    constructor(apiKey: string, options: Record<string, unknown>) {
      bootstrap.constructions.push({ apiKey, options })
    }
  }
  return { __esModule: true, default: FakePostHog }
})

import {
  POSTHOG_UNCONFIGURED_NOTICE,
  isPostHogEnabled,
  mobilePostHogBeforeSend,
  reportUnconfiguredAnalytics,
  posthog,
  posthogProviderClient,
} from './posthog'
import {
  SHARE_CARD_SHARED_ALLOWED_PROPERTIES,
  mobileAnalyticsPrivacyFilter,
} from '@couture/api-client'

bootstrap.restoreConsole()

describe('mobile PostHog provider configuration', () => {
  it('reports analytics as disabled when no API key is configured', () => {
    expect(isPostHogEnabled).toBe(false)
  })

  /**
   * The core ritual must not depend on analytics being configured, so an
   * unconfigured build still gets a real client object that simply does nothing.
   */
  it('still constructs a usable client with the provider switched off', () => {
    expect(posthogProviderClient).toBeDefined()
    expect(bootstrap.constructions).toHaveLength(1)
    expect(bootstrap.constructions[0]?.apiKey).toBe('placeholder_key')
    expect(bootstrap.constructions[0]?.options).toMatchObject({ disabled: true })
  })

  it('defaults to the PostHog US cloud host', () => {
    expect(bootstrap.constructions[0]?.options).toMatchObject({
      host: 'https://us.i.posthog.com',
    })
  })

  /**
   * Silent analytics is a support trap; the operator has to be told. Story 6.15c: a development
   * bundle tells them at info level, because a warning is a LogBox toast over the screen in
   * Expo Go 56; a release bundle without a key still warns.
   */
  it('tells a development bundle that analytics is disabled and names the env var to set', () => {
    const message = bootstrap.notices.flat().join(' ')
    expect(message).toContain('PostHog API key not configured')
    expect(message).toContain('POSTHOG_API_KEY')
    expect(bootstrap.warnings.flat().join(' ')).not.toContain('PostHog API key')
  })

  it('warns in a release bundle and informs in a development bundle', () => {
    const log = { info: vi.fn(), warn: vi.fn() }
    reportUnconfiguredAnalytics(false, log)
    expect(log.warn).toHaveBeenCalledExactlyOnceWith(POSTHOG_UNCONFIGURED_NOTICE)
    expect(log.info).not.toHaveBeenCalled()
    log.warn.mockClear()
    reportUnconfiguredAnalytics(true, log)
    expect(log.info).toHaveBeenCalledExactlyOnceWith(POSTHOG_UNCONFIGURED_NOTICE)
    expect(log.warn).not.toHaveBeenCalled()
  })

  /**
   * Batching and retry settings are the reason a degraded network does not turn
   * into dropped events or a drained battery, so they are part of the contract.
   */
  it('queues and retries events instead of sending one request per event', () => {
    expect(bootstrap.constructions[0]?.options).toMatchObject({
      flushAt: 20,
      flushInterval: 10000,
      maxBatchSize: 100,
      maxQueueSize: 1000,
      fetchRetryCount: 3,
      requestTimeout: 10000,
      captureAppLifecycleEvents: true,
    })
  })

  /**
   * Production analytics privacy: members are 13 to 15 (with guardian consent) and
   * upload wardrobe photos, so the app sends explicit events, screens and exceptions
   * only. No session replay, no surveys, no person profile for anonymous members, and
   * no feature flag or remote config request (the app reads no PostHog flag).
   */
  it('U-ANALYTICS-PRIVACY-MOBILE: turns replay, surveys and flags off and exceptions on', () => {
    expect(bootstrap.constructions[0]?.options).toMatchObject({
      enableSessionReplay: false,
      disableSurveys: true,
      disableRemoteConfig: true,
      preloadFeatureFlags: false,
      sendFeatureFlagEvent: false,
      disableGeoip: true,
      personProfiles: 'identified_only',
      errorTracking: {
        autocapture: {
          uncaughtExceptions: true,
          unhandledRejections: true,
          console: false,
        },
      },
    })
  })

  it('U-ANALYTICS-PRIVACY-MOBILE: runs the privacy filter first, then the share allowlist', () => {
    const hooks = bootstrap.constructions[0]?.options.before_send as ((
      event: HookEvent | null
    ) => HookEvent | null)[]
    expect(hooks).toEqual([mobileAnalyticsPrivacyFilter, mobilePostHogBeforeSend])
    const viewed: HookEvent = {
      event: 'tab_one_viewed',
      properties: {
        locale: 'en-US',
        email: 'member@example.com',
        displayName: 'Teen Member',
        date_of_birth: '2011-04-01',
        $device_name: "Alice's iPhone",
      } as HookEvent['properties'],
      $set: { email: 'member@example.com', plan: 'premium' } as HookEvent['$set'],
      $set_once: { birthdate: '2011-04-01' } as HookEvent['$set'],
    }
    const sent = hooks.reduce<HookEvent | null>((event, hook) => hook(event), viewed)
    expect(sent).toEqual({
      event: 'tab_one_viewed',
      properties: {
        locale: 'en-US',
        $geoip_disable: true,
        $ip: null,
        $process_person_profile: false,
      },
    })
  })

  /** The legacy alias must stay the same instance while the facade rolls out. */
  it('exposes the legacy alias as the same client instance', () => {
    expect(posthog).toBe(posthogProviderClient)
  })
})

type HookEvent = NonNullable<Parameters<typeof mobilePostHogBeforeSend>[0]>
const timestamp = new Date('2026-10-30T12:00:00.000Z')
function shareEvent(properties: Record<string, unknown>): HookEvent {
  return {
    uuid: '0192f0c4-0000-7000-8000-000000000001',
    event: 'share_card_shared',
    timestamp,
    properties: properties as HookEvent['properties'],
    $set: { email: 'member@example.com' } as HookEvent['$set'],
    $set_once: { first_seen_url: 'https://couturecast.app/p/1' } as HookEvent['$set'],
  }
}
const enriched = {
  client: 'ios',
  target: 'instagram',
  outcome: 'completed',
  duration_ms: 1840,
  locale: 'en-US',
  token: 'phc_project',
  distinct_id: 'anon-1',
  $lib: 'posthog-react-native',
  $lib_version: '4.36.1',
  $os: 'iOS',
  $device_type: 'Mobile',
  $screen_name: 'community/post-123',
  $current_url: 'https://couturecast.app/share/post-123?token=secret',
  $app_build: '42',
  $session_id: 'session-1',
  registered_super_property: 'plan-premium',
  $set: { email: 'member@example.com' },
  $set_once: { first_seen: 'yesterday' },
  caption: 'Tall boots for a wet morning',
  sha256: 'a'.repeat(64),
}

describe('U-SHARE-SANITIZER-MOBILE: before_send for share_card_shared', () => {
  it('installs the exported hook as the last SDK before_send hook', () => {
    expect(bootstrap.constructions[0]?.options.before_send).toEqual([
      mobileAnalyticsPrivacyFilter,
      mobilePostHogBeforeSend,
    ])
  })

  it('keeps the envelope, allowlists properties and removes every $set', () => {
    const result = mobilePostHogBeforeSend(shareEvent(enriched))
    expect(result).toEqual({
      uuid: '0192f0c4-0000-7000-8000-000000000001',
      event: 'share_card_shared',
      timestamp,
      properties: {
        client: 'ios',
        target: 'instagram',
        outcome: 'completed',
        duration_ms: 1840,
        locale: 'en-US',
        token: 'phc_project',
        distinct_id: 'anon-1',
        $lib: 'posthog-react-native',
        $lib_version: '4.36.1',
        $os: 'iOS',
        $device_type: 'Mobile',
        $geoip_disable: true,
        $ip: null,
        $process_person_profile: false,
      },
    })
    expect(result).not.toHaveProperty('$set')
    expect(result).not.toHaveProperty('$set_once')
    expect(
      Object.keys(result?.properties ?? {}).every((key) =>
        (SHARE_CARD_SHARED_ALLOWED_PROPERTIES as readonly string[]).includes(key)
      )
    ).toBe(true)
  })

  it.each([
    ['an invalid outcome pair', { ...enriched, client: 'android' }],
    ['a missing business key', { ...enriched, duration_ms: undefined }],
    ['a raw package target', { ...enriched, target: 'com.instagram.android' }],
  ])('drops the event on %s and logs a closed code', (_name, properties) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(mobilePostHogBeforeSend(shareEvent(properties))).toBeNull()
    expect(warn.mock.calls).toEqual([['[cc69-analytics] share_event_dropped']])
  })

  it('returns null instead of throwing when reading the event fails', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const hostile = {
      event: 'share_card_shared',
      get properties(): never {
        throw new Error(`file:///cache/share-cards/cc69-share-1.png ${'b'.repeat(64)}`)
      },
    } as unknown as HookEvent
    expect(() => mobilePostHogBeforeSend(hostile)).not.toThrow()
    expect(mobilePostHogBeforeSend(hostile)).toBeNull()
    expect(warn.mock.calls.flat().join(' ')).not.toMatch(/file:|[a-f0-9]{64}/)
  })

  it('drops an event whose required key holds a cyclic value, with one closed code', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const cyclic: Record<string, unknown> = { path: 'file:///cache/cc69-share-1.png' }
    cyclic.self = cyclic
    expect(
      mobilePostHogBeforeSend(shareEvent({ ...enriched, outcome: cyclic }))
    ).toBeNull()
    expect(warn.mock.calls).toEqual([['[cc69-analytics] share_event_dropped']])
  })

  it('strips a cyclic value under a non-allowlisted key and keeps the event serializable', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const properties: Record<string, unknown> = { ...enriched }
    properties.self = properties
    const result = mobilePostHogBeforeSend(shareEvent(properties))
    expect(result?.properties).not.toHaveProperty('self')
    expect(result?.properties).toMatchObject({
      outcome: 'completed',
      $geoip_disable: true,
    })
    expect(() => JSON.stringify(result)).not.toThrow()
    expect(warn).not.toHaveBeenCalled()
  })

  it('passes every other event through unchanged, by reference', () => {
    const other: HookEvent = {
      event: 'ritual_created',
      properties: { $current_url: 'https://couturecast.app', locale: 'en-US' },
      $set: { plan: 'premium' },
    }
    expect(mobilePostHogBeforeSend(other)).toBe(other)
    expect(mobilePostHogBeforeSend(null)).toBeNull()
  })
})
