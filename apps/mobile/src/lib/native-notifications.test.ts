// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
// Learning path Step 58: Production status and nightly health, production follow-ups.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#production-follow-ups-after-the-project-close
// Learning path Step 43: Realtime engagement and push notifications.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-43-realtime-engagement-and-push-notifications
// Story 6.5 native boundaries are controlled; registration/preferences use actual HTTP wrappers.
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  NotificationResponse,
  Notification,
  DevicePushToken,
  ExpoPushTokenOptions,
} from 'expo-notifications'
import { server } from '../test-utils/msw/server'
const device = vi.hoisted(() => {
  const state = {
    owner: 'member-a' as string | null,
    granted: true,
    transferDuringToken: false,
    storage: new Map<string, string>(),
    tokenDelay: 0,
    tokenHook: undefined as
      | ((options: ExpoPushTokenOptions) => Promise<{ data: string }>)
      | undefined,
    rotation: undefined as ((token: DevicePushToken) => void) | undefined,
    permissionHook: undefined as (() => Promise<{ granted: boolean }>) | undefined,
    requestGranted: false,
    requests: 0,
    platform: 'ios',
    handler: undefined as
      | undefined
      | { handleNotification: (notification: Notification) => Promise<unknown> },
    response: undefined as undefined | ((value: NotificationResponse) => void),
    startup: null as NotificationResponse | null,
    startupError: false,
    lifecycle: undefined as undefined | ((state: string) => void),
    auth: undefined as undefined | (() => void),
    logout: undefined as undefined | ((token?: string) => Promise<void>),
    removals: vi.fn(),
    clearResponse: vi.fn().mockResolvedValue(undefined),
    channel: vi.fn().mockResolvedValue(undefined),
  }
  // Metro executes this load during native bootstrap. The browser supplies that boundary.
  const browser = globalThis as { require?: (name: string) => unknown }
  const originalRequire = browser.require
  browser.require = (name: string) =>
    name === 'expo-notifications'
      ? {
          setNotificationHandler: (value: typeof state.handler) =>
            (state.handler = value),
        }
      : originalRequire?.(name)
  return state
})
vi.mock('expo-constants', () => ({
  AppOwnership: { Expo: 'expo' },
  default: { easConfig: { projectId: 'isolated-test-project' } },
}))
vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return device.platform
    },
  },
  AppState: {
    addEventListener: (_: string, callback: (state: string) => void) => {
      device.lifecycle = callback
      return { remove: device.removals }
    },
  },
}))
vi.mock('expo-secure-store', () => ({
  getItemAsync: (key: string) => Promise.resolve(device.storage.get(key) ?? null),
  setItemAsync: (key: string, value: string) => {
    device.storage.set(key, value)
    return Promise.resolve()
  },
  deleteItemAsync: (key: string) => {
    device.storage.delete(key)
    return Promise.resolve()
  },
}))
vi.mock('expo-crypto', () => ({
  randomUUID: () => '63100000-0000-4000-8000-000000000001',
}))
vi.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: (callback: typeof device.response) => {
    device.response = callback
    return { remove: device.removals }
  },
  setNotificationChannelAsync: device.channel,
  AndroidImportance: { DEFAULT: 3 },
  addPushTokenListener: (callback: (token: DevicePushToken) => void) => {
    device.rotation = callback
    return { remove: device.removals }
  },
  getLastNotificationResponseAsync: () =>
    device.startupError
      ? Promise.reject(new Error('startup unavailable'))
      : Promise.resolve(device.startup),
  clearLastNotificationResponseAsync: device.clearResponse,
  getPermissionsAsync: () =>
    device.permissionHook?.() ?? Promise.resolve({ granted: device.granted }),
  requestPermissionsAsync: () => {
    device.requests++
    return Promise.resolve({ granted: device.granted || device.requestGranted })
  },
  getExpoPushTokenAsync: async (options: ExpoPushTokenOptions) => {
    if (device.tokenHook) return device.tokenHook(options)
    if (device.tokenDelay)
      await new Promise((resolve) => setTimeout(resolve, device.tokenDelay))
    if (device.transferDuringToken) device.owner = 'member-b'
    return Promise.resolve({ data: 'ExpoPushToken[synthetic_local_device]' })
  },
}))
vi.mock('./native-session', () => ({
  nativeSessionIdentity: () => device.owner,
  subscribeNativeSession: (callback: () => void) => {
    device.auth = callback
    return device.removals
  },
  beforeNativeLogout: (callback: typeof device.logout) => {
    device.logout = callback
    return device.removals
  },
}))
vi.mock('./mobile-auth', () => ({
  resolveMobileAccessToken: () => Promise.resolve(`fixture-${device.owner}`),
}))
import {
  enableNativeCommunityNotifications,
  reconcileNativeRegistration,
  startNativeNotifications,
} from './native-notifications'
import { isModerationSlaPush } from './native-notification-policy.native'
let patches = 0
let registrations = 0
beforeEach(() => {
  device.platform = 'ios'
  device.startup = null
  device.startupError = false
  device.owner = 'member-a'
  device.granted = true
  device.transferDuringToken = false
  device.storage.clear()
  device.tokenDelay = 0
  device.tokenHook = undefined
  device.rotation = undefined
  device.permissionHook = undefined
  device.requestGranted = false
  device.requests = 0
  patches = 0
  registrations = 0
  process.env.EXPO_PUBLIC_API_BASE_URL = window.location.origin
  const settings = {
    enabled: false,
    pushEnabled: true,
    quietHoursEnabled: false,
    quietHoursStart: '22:00',
    quietHoursEnd: '07:00',
    timezone: 'UTC',
    revision: 'owned-settings',
  }
  server.use(
    http.post('*/api/v1/notifications/push-tokens', () => {
      registrations++
      return HttpResponse.json({
        data: {
          registrationId: '63100000-0000-4000-8000-000000000002',
          bindingGeneration: 1,
          platform: 'ios',
          permission: 'granted',
          lastUsedAt: new Date().toISOString(),
        },
      })
    }),
    http.get('*/api/v1/community/notification-preferences', () =>
      HttpResponse.json({ data: settings })
    ),
    http.patch('*/api/v1/community/notification-preferences', () => {
      patches++
      return HttpResponse.json({ data: { ...settings, enabled: true } })
    })
  )
})
describe('native permission and binding enablement', () => {
  it('R10 escalates an enable request joined to background permission work', async () => {
    device.granted = false
    device.requestGranted = true
    let release!: (value: { granted: boolean }) => void
    device.permissionHook = () => {
      device.permissionHook = undefined
      return new Promise((resolve) => {
        release = resolve
      })
    }
    const background = reconcileNativeRegistration()
    await vi.waitFor(() => expect(release).toBeTypeOf('function'))
    const enabling = enableNativeCommunityNotifications()
    release({ granted: false })
    await background
    await enabling
    expect(device.requests).toBe(1)
    expect(patches).toBe(1)
  })
  it('R10 initially reconciles and drains the latest delivered native rotation after an older flight', async () => {
    let release!: (value: { data: string }) => void
    const options: ExpoPushTokenOptions[] = []
    device.tokenHook = (value) => {
      options.push(value)
      if (options.length === 1)
        return new Promise((resolve) => {
          release = resolve
        })
      return Promise.resolve({ data: 'ExpoPushToken[rotated_local_device]' })
    }
    const bound: string[] = []
    server.use(
      http.post('*/api/v1/notifications/push-tokens', async ({ request }) => {
        const body = (await request.json()) as { token: string }
        bound.push(body.token)
        return HttpResponse.json({
          data: {
            registrationId: '63100000-0000-4000-8000-000000000002',
            bindingGeneration: bound.length,
            platform: 'ios',
            permission: 'granted',
            lastUsedAt: new Date().toISOString(),
          },
        })
      })
    )
    const close = await startNativeNotifications({ ready: () => true, open: vi.fn() })
    try {
      await vi.waitFor(() => expect(release).toBeTypeOf('function'))
      const delivered: DevicePushToken = { type: 'ios', data: 'new-native-token' }
      device.rotation!(delivered)
      const flight = reconcileNativeRegistration()
      release({ data: 'ExpoPushToken[older_local_device]' })
      await flight
      expect(options).toHaveLength(2)
      expect(options[1]?.devicePushToken).toEqual(delivered)
      expect(bound).toEqual([
        'ExpoPushToken[older_local_device]',
        'ExpoPushToken[rotated_local_device]',
      ])
    } finally {
      close()
    }
  })
  it('R10 gives HTTP a fresh deadline after slow OS token work', async () => {
    device.tokenDelay = 5100
    expect((await enableNativeCommunityNotifications()).enabled).toBe(true)
    expect(registrations).toBe(1)
  }, 10000)
  it('R10 reconciles a server-pruned binding through the authenticated listing before retry', async () => {
    device.storage.set(
      'couturecast.push-registration',
      JSON.stringify({
        owner: 'member-a',
        registrationId: 'stale-owned-binding',
        bindingGeneration: 3,
        platform: 'ios',
        permission: 'granted',
        lastUsedAt: new Date().toISOString(),
      })
    )
    const bodies: Record<string, unknown>[] = []
    let lists = 0
    server.use(
      http.get('*/api/v1/notifications/push-tokens', () => {
        lists++
        return HttpResponse.json({ data: { registrations: [] } })
      }),
      http.post('*/api/v1/notifications/push-tokens', async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>)
        return bodies.length === 1
          ? HttpResponse.json({ code: 'binding_changed' }, { status: 409 })
          : HttpResponse.json({
              data: {
                registrationId: 'fresh-owned-binding',
                bindingGeneration: 1,
                platform: 'ios',
                permission: 'granted',
                lastUsedAt: new Date().toISOString(),
              },
            })
      })
    )
    await enableNativeCommunityNotifications()
    expect(lists).toBe(1)
    expect(bodies).toHaveLength(2)
    expect(bodies[0]).toMatchObject({
      expectedBinding: { registrationId: 'stale-owned-binding', bindingGeneration: 3 },
    })
    expect(bodies[1]?.expectedBinding).toBeUndefined()
    expect(bodies[1]?.transfer).toBeUndefined()
  })
  it('keeps opt-in off when OS permission is denied', async () => {
    device.granted = false
    await expect(enableNativeCommunityNotifications()).rejects.toThrow(
      'notification_permission_denied'
    )
    expect(registrations).toBe(0)
    expect(patches).toBe(0)
  })
  it('fences a switch while the OS token request is outstanding', async () => {
    device.transferDuringToken = true
    await expect(enableNativeCommunityNotifications()).rejects.toThrow()
    expect(registrations).toBe(0)
    expect(patches).toBe(0)
  })
  it('enables only after successful registration for the same canonical owner', async () => {
    expect((await enableNativeCommunityNotifications()).enabled).toBe(true)
    expect(registrations).toBe(1)
    expect(patches).toBe(1)
    expect(
      JSON.parse(device.storage.get('couturecast.push-registration')!)
    ).toMatchObject({ owner: 'member-a', bindingGeneration: 1 })
  })
})

const binding = (owner = 'member-a') => ({
  owner,
  registrationId: 'owned-registration',
  bindingGeneration: 4,
  platform: 'ios',
  permission: 'granted',
  lastUsedAt: new Date().toISOString(),
})
const notificationData = () => ({
  version: 1,
  notificationId: '63100000-0000-4000-8000-000000000004',
  source: 'notification',
  type: 'community',
  cardId: 'post-fixture',
  expiresAt: new Date(Date.now() + 60000).toISOString(),
})
const responseFor = (data: unknown) =>
  ({
    actionIdentifier: 'default',
    notification: { request: { content: { data } } },
  }) as NotificationResponse

describe('native OS response, cleanup and revocation boundaries', () => {
  it('installs the foreground handler before starting response listeners and keeps it after cleanup', async () => {
    device.owner = null
    const handler = device.handler
    expect(handler).toBeDefined()
    const close = await startNativeNotifications({ ready: () => true, open: vi.fn() })
    close()
    expect(device.handler).toBe(handler)
    await expect(
      handler!.handleNotification(responseFor(notificationData()).notification)
    ).resolves.toMatchObject({ shouldShowBanner: true, shouldPlaySound: false })
  })

  it('buffers cold response until authenticated readiness, deduplicates and detaches every listener', async () => {
    device.owner = null
    device.startup = responseFor(notificationData())
    let ready = false
    let drain!: () => void
    const removeReady = vi.fn(),
      open = vi.fn()
    const close = await startNativeNotifications({
      ready: () => ready,
      open,
      subscribeReady: (fn) => {
        drain = fn
        return removeReady
      },
    })
    expect(open).not.toHaveBeenCalled()
    expect(
      await device.handler!.handleNotification(device.startup.notification)
    ).toMatchObject({ shouldShowBanner: true, shouldPlaySound: false })
    expect(
      await device.handler!.handleNotification(
        responseFor({ arbitrary: true }).notification
      )
    ).toMatchObject({ shouldShowBanner: false })
    device.owner = 'member-a'
    ready = true
    drain()
    expect(open).toHaveBeenCalledWith(device.startup.notification.request.content.data)
    device.response!(device.startup)
    expect(open).toHaveBeenCalledTimes(1)
    expect(device.clearResponse).toHaveBeenCalledTimes(1)
    close()
    expect(device.handler).toBeDefined()
    expect(device.removals).toHaveBeenCalledTimes(5)
    expect(removeReady).toHaveBeenCalledTimes(1)
    device.rotation!({ type: 'ios', data: 'late' })
    device.auth!()
    device.lifecycle!('active')
    drain()
    device.response!(
      responseFor({
        ...notificationData(),
        notificationId: '63100000-0000-4000-8000-000000000005',
      })
    )
    expect(open).toHaveBeenCalledTimes(1)
    expect(registrations).toBe(0)
  })
  it('cleans up partial response startup failure', async () => {
    device.owner = null
    device.startupError = true
    await expect(
      startNativeNotifications({ ready: () => true, open: vi.fn() })
    ).rejects.toThrow('startup unavailable')
    expect(device.removals).toHaveBeenCalledTimes(5)
    expect(device.handler).toBeDefined()
  })
  it('reconciles on foreground and owner notification, while background does no registration', async () => {
    device.owner = null
    const close = await startNativeNotifications({ ready: () => true, open: vi.fn() })
    try {
      device.lifecycle!('background')
      expect(registrations).toBe(0)
      device.owner = 'member-a'
      device.auth!()
      await reconcileNativeRegistration()
      expect(registrations).toBe(1)
      device.lifecycle!('active')
      await reconcileNativeRegistration()
      expect(registrations).toBe(2)
    } finally {
      close()
    }
  })
  it('revokes only the recorded binding generation when OS permission disappears', async () => {
    device.storage.set('couturecast.push-registration', JSON.stringify(binding()))
    device.granted = false
    const removed: unknown[] = []
    server.use(
      http.delete('*/api/v1/notifications/push-tokens/:id', ({ request, params }) => {
        removed.push({
          id: params.id,
          body: {
            bindingGeneration: Number(
              new URL(request.url).searchParams.get('bindingGeneration')
            ),
          },
        })
        return HttpResponse.json({ data: { removed: true } })
      })
    )
    await expect(reconcileNativeRegistration()).rejects.toThrow(
      'notification_permission_denied'
    )
    expect(removed).toEqual([
      { id: 'owned-registration', body: { bindingGeneration: 4 } },
    ])
    expect(device.storage.has('couturecast.push-registration')).toBe(false)
    expect(registrations).toBe(0)
  })
  it('keeps failed logout cleanup durable and retries it before a new binding', async () => {
    device.owner = null
    const close = await startNativeNotifications({ ready: () => true, open: vi.fn() })
    device.storage.set('couturecast.push-registration', JSON.stringify(binding()))
    let attempts = 0
    server.use(
      http.delete('*/api/v1/notifications/push-tokens/:id', () => {
        attempts++
        return attempts === 1
          ? HttpResponse.json({}, { status: 503 })
          : HttpResponse.json({ data: { removed: true } })
      })
    )
    try {
      await expect(device.logout!('captured-fixture-token')).rejects.toThrow()
      expect(device.storage.has('couturecast.push-registration')).toBe(false)
      expect(JSON.parse(device.storage.get('couturecast.push-cleanup')!)).toMatchObject({
        owner: 'member-a',
        bindingGeneration: 4,
      })
      device.owner = 'member-a'
      await reconcileNativeRegistration()
      expect(attempts).toBe(2)
      expect(registrations).toBe(1)
      expect(device.storage.has('couturecast.push-cleanup')).toBe(false)
    } finally {
      close()
    }
  })
  it('retains cleanup without a logout bearer and permits explicit transfer by the new owner', async () => {
    device.owner = null
    const close = await startNativeNotifications({ ready: () => true, open: vi.fn() })
    device.storage.set('couturecast.push-registration', JSON.stringify(binding()))
    const bodies: unknown[] = []
    server.use(
      http.post('*/api/v1/notifications/push-tokens', async ({ request }) => {
        bodies.push(await request.json())
        const { owner, ...publicBinding } = binding('member-b')
        expect(owner).toBe(device.owner)
        return HttpResponse.json({ data: publicBinding })
      })
    )
    try {
      await device.logout!()
      expect(device.storage.has('couturecast.push-cleanup')).toBe(true)
      device.owner = 'member-b'
      await reconcileNativeRegistration()
      expect(bodies).toEqual([
        expect.objectContaining({
          transfer: true,
          expectedBinding: { registrationId: 'owned-registration', bindingGeneration: 4 },
        }),
      ])
      expect(
        JSON.parse(device.storage.get('couturecast.push-registration')!)
      ).toMatchObject({ owner: 'member-b' })
      expect(device.storage.has('couturecast.push-cleanup')).toBe(false)
    } finally {
      close()
    }
  })
  it('creates Android channel and rejects nonnative registration before HTTP', async () => {
    device.platform = 'web'
    await expect(reconcileNativeRegistration()).rejects.toThrow(
      'Native notification device required.'
    )
    expect(registrations).toBe(0)
    device.platform = 'android'
    await reconcileNativeRegistration()
    expect(device.channel).toHaveBeenCalledWith('community', {
      name: 'CoutureCast',
      importance: 3,
    })
    expect(registrations).toBe(1)
  })
})

it('keeps response navigation available during OS registration failures and recovers on permission restoration', async () => {
  device.granted = false
  device.startup = responseFor(notificationData())
  device.clearResponse.mockRejectedValueOnce(new Error('OS response storage unavailable'))
  const open = vi.fn()
  const close = await startNativeNotifications({ ready: () => true, open })
  try {
    await expect(reconcileNativeRegistration()).rejects.toThrow(
      'notification_permission_denied'
    )
    expect(open).toHaveBeenCalledTimes(1)
    expect(device.clearResponse).toHaveBeenCalledTimes(1)
    device.rotation!({ type: 'ios', data: 'denied-token' })
    await expect(reconcileNativeRegistration()).rejects.toThrow(
      'notification_permission_denied'
    )
    device.auth!()
    await expect(reconcileNativeRegistration()).rejects.toThrow(
      'notification_permission_denied'
    )
    device.lifecycle!('active')
    await expect(reconcileNativeRegistration()).rejects.toThrow(
      'notification_permission_denied'
    )
    expect(registrations).toBe(0)
    device.granted = true
    await reconcileNativeRegistration()
    expect(registrations).toBe(1)
    device.response!(device.startup)
    expect(open).toHaveBeenCalledTimes(1)
  } finally {
    close()
  }
})

// Production follow-up 2026-11-19: moderation SLA alerts from the API's Expo push channel
// (apps/api/src/modules/moderation/moderation-sla.channel.ts). Its data block is exactly this.
const moderationSlaData = () => ({ version: 1, source: 'moderation_sla' })

describe('moderation SLA push on the device', () => {
  it.each([
    ['the data block the API sends', moderationSlaData(), true],
    ['that source with extra fields', { source: 'moderation_sla', alertId: 'a1' }, true],
    ['a community push', notificationData(), false],
    ['another source', { version: 1, source: 'notification' }, false],
    ['the source in another case', { source: 'Moderation_SLA' }, false],
    ['the source nested one level down', { data: { source: 'moderation_sla' } }, false],
    ['no source', { version: 1 }, false],
    ['the bare string', 'moderation_sla', false],
    ['null', null, false],
    ['undefined', undefined, false],
    ['an array', ['moderation_sla'], false],
  ])('isModerationSlaPush: %s is %s', (_name, data, expected) => {
    expect(isModerationSlaPush(data)).toBe(expected)
  })

  // Starting the listeners also starts a registration in the background. Each handler test
  // settles it (a later reconcile joins the one in flight) and stops the listeners, so no
  // registration carries into the next test after its mocks reset.
  async function settle(close: () => void) {
    close()
    await reconcileNativeRegistration().catch(() => undefined)
  }

  it('shows a foreground banner with sound for a moderation SLA push, and nothing for an unknown one', async () => {
    const close = await startNativeNotifications({ ready: () => true, open: vi.fn() })
    try {
      const handle = (data: unknown) =>
        device.handler!.handleNotification(responseFor(data).notification)
      expect(await handle(moderationSlaData())).toEqual({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      })
      expect(await handle(notificationData())).toEqual({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
      })
      for (const other of [
        { version: 1, source: 'billing' },
        { arbitrary: true },
        null,
      ]) {
        expect(await handle(other)).toEqual({
          shouldShowBanner: false,
          shouldShowList: false,
          shouldPlaySound: false,
          shouldSetBadge: false,
        })
      }
    } finally {
      await settle(close)
    }
  })

  it('opens nothing in the app when a moderation SLA push is tapped', async () => {
    const open = vi.fn()
    const close = await startNativeNotifications({ ready: () => true, open })
    try {
      device.response!(responseFor(moderationSlaData()))
      expect(open).not.toHaveBeenCalled()
    } finally {
      await settle(close)
    }
  })

  it('registers on Android only the community channel, which the API push targets', async () => {
    device.platform = 'android'
    device.channel.mockClear()
    await reconcileNativeRegistration()
    // The API sends moderation alerts with channelId 'community' (MODERATION_SLA_ANDROID_CHANNEL_ID),
    // so this channel must exist before the token is registered.
    expect(device.channel.mock.calls).toEqual([
      ['community', { name: 'CoutureCast', importance: 3 }],
    ])
    expect(registrations).toBe(1)
  })

  it('creates no Android channel on iOS', async () => {
    device.channel.mockClear()
    await reconcileNativeRegistration()
    expect(device.channel).not.toHaveBeenCalled()
    expect(registrations).toBe(1)
  })
})
