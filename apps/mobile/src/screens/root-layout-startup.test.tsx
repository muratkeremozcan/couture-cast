// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
// Learning path Step 49: Native platform sharing.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-49-native-platform-sharing
// Learning path Step 68: Five-tab navigation and back pattern.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-68-five-tab-navigation-and-back-pattern
// Story CC-7.11 test owner (TEA): 7.11-NAT-021, the root stack registers the titles of Style and
// the guardian and teen dashboards (D7, D10) beside the existing sub-screens, under the shared
// stack top bar, with the tab group's anchor listeners.
// Test design: _bmad-output/test-artifacts/test-design-7-11-five-tab-navigation-back-pattern.md
// Learning path Step 69: Looks tab for saved looks, ideas and plans.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-69-looks-tab-for-saved-looks-ideas-and-plans
// Story CC-7.12 test owner (TEA): 7.12-NAT-020 (D5), the root stack registers the saved look
// screen untitled (it titles itself with the look's name once read) under the shared top bar with
// its back control; the planner route is a redirect the stack gives no screen entry (D11).
// Test design: _bmad-output/test-artifacts/test-design-7-12-looks-tab-saved-looks-ideas-plans.md.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-102-find-display-preferences-and-read-today-weather
/**
 * Story 6.9 G01: the root layout runs the share-card startup sweeps.
 *
 * `app/**` sits outside the vitest include, so this file lives under `src/` and mounts
 * `@/app/_layout` with the navigation shell, fonts, splash and native sessions mocked.
 * Covers U-SHARE-LEASE "age sweep at startup" (AC4), plus the modal options and the root
 * status bar the layout ships.
 *
 * Requires `react-native-reanimated` aliased to a stub in `vitest.config.ts`: the layout's
 * side-effect import reaches React Native's Flow-typed `ReactFabric` shim, which Vite's
 * dependency scan cannot parse, and a `vi.mock` factory cannot stop that scan.
 */
import type { ReactNode } from 'react'
import Constants, { AppOwnership } from 'expo-constants'
import type { NotificationHandler } from 'expo-notifications'
import { waitFor } from '@testing-library/react'
import { render } from 'vitest-browser-react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as DisplayPreferencesModule from '@/src/lib/display-preferences'

const layout = vi.hoisted(() => {
  // Metro resolves `require('../assets/fonts/...')` at build time; the browser runner has
  // no `require`, and the mocked `useFonts` ignores the asset ids anyway.
  const runtime = globalThis as { require?: (specifier: string) => unknown }
  runtime.require ??= () => 1
  const policy = { loads: 0, handler: undefined as NotificationHandler | undefined }
  return {
    policy,
    async loadNativePolicy(evaluate: () => Promise<unknown>) {
      const previous = runtime.require
      runtime.require = (specifier) => {
        if (specifier !== 'expo-notifications') return previous?.(specifier)
        policy.loads += 1
        return {
          setNotificationHandler: (handler: NotificationHandler) => {
            policy.handler = handler
          },
        }
      }
      try {
        await evaluate()
      } finally {
        runtime.require = previous
      }
    },
    screens: [] as { name: string; options?: Record<string, unknown> }[],
    stackOptions: [] as Record<string, unknown>[],
    reduceMotion: false,
    statusBars: [] as Record<string, unknown>[],
    activityStatusBarAvailable: false,
    activityStatusBarWrites: [] as boolean[],
    // Plain counters: a `vi.fn` subscribes to every promise it returns (settledResults),
    // which would handle a rejection the layout forgot to catch and hide the bug.
    sweepCalls: 0,
    cleanupCalls: 0,
    notificationListeners: 0,
    widgetSteps: [] as string[],
    checkWidgets: (): Promise<void> => Promise.resolve(),
    startupResult: (): Promise<void> => Promise.resolve(),
    initializeLanguage: (): Promise<void> => Promise.resolve(),
    loadDisplay: undefined as (() => Promise<void>) | undefined,
    pathname: '/',
    trackedScreens: [] as string[],
  }
})

vi.mock('@/src/lib/share-card-share', () => ({
  sweepExpiredShareCardFiles: () => {
    layout.sweepCalls += 1
    return layout.startupResult()
  },
}))
vi.mock('@/src/lib/share-card-save', () => ({
  cleanOrphanShareCards: () => {
    layout.cleanupCalls += 1
    return layout.startupResult()
  },
}))
vi.mock('@/src/lib/share-card-native-fixture', () => ({
  startShareCardNativeFixture: () => () => undefined,
}))
vi.mock('@/components/android-share-card-presentation', () => ({
  AndroidShareCardPresentation: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@expo/vector-icons/FontAwesome', () => ({ default: { font: {} } }))
vi.mock('expo-constants', () => ({
  default: { appOwnership: null },
  AppOwnership: { Expo: 'expo' },
}))
// Resolve the native policy for the real root's side-effect import in the browser runner.
vi.mock('@/src/lib/native-notification-policy', async () => {
  const { Platform } = await import('react-native')
  const originalOS = Platform.OS
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' })
  try {
    await layout.loadNativePolicy(
      () => import('@/src/lib/native-notification-policy.native.js')
    )
  } finally {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS })
  }
  return {}
})
vi.mock('expo-font', () => ({ useFonts: () => [true, null] }))
vi.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: () => Promise.resolve(),
  hideAsync: () => Promise.resolve(),
}))
vi.mock('../../modules/modal-system-bars', () => ({
  activityStatusBarAvailable: () => layout.activityStatusBarAvailable,
  setActivityStatusBar: (darkIcons: boolean) => {
    layout.activityStatusBarWrites.push(darkIcons)
    return Promise.resolve(true)
  },
}))
vi.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'test://settings/',
  getInfoAsync: () => Promise.resolve({ exists: false }),
  writeAsStringAsync: () => Promise.resolve(),
}))
vi.mock('expo-status-bar', () => ({
  StatusBar: (props: Record<string, unknown>) => {
    layout.statusBars.push(props)
    return null
  },
}))
vi.mock('expo-router', () => {
  const Stack = ({
    children,
    screenOptions,
  }: {
    children: ReactNode
    screenOptions?: Record<string, unknown>
  }) => {
    if (screenOptions) layout.stackOptions.push(screenOptions)
    return children
  }
  Stack.Screen = (props: { name: string; options?: Record<string, unknown> }) => {
    layout.screens.push(props)
    return null
  }
  const router = { push: () => undefined, replace: () => undefined }
  return {
    ErrorBoundary: () => null,
    Stack,
    usePathname: () => layout.pathname,
    useRouter: () => router,
    useRootNavigationState: () => ({ key: 'root' }),
  }
})
vi.mock('expo-notifications', () => ({
  addNotificationReceivedListener: () => {
    layout.notificationListeners += 1
    return { remove: () => undefined }
  },
}))
vi.mock('expo-router/react-navigation', () => ({
  DarkTheme: {},
  DefaultTheme: {},
  ThemeProvider: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }),
}))
vi.mock('@/src/analytics/mobile-analytics', () => ({
  MobileAnalyticsProvider: ({ children }: { children: ReactNode }) => children,
  mobileAnalyticsClient: {
    screen: (name: string) => {
      layout.trackedScreens.push(name)
      return Promise.resolve()
    },
    getDistinctId: () => '',
  },
}))
vi.mock('@/src/analytics/track-events', () => ({
  trackMobileAlertReceived: () => undefined,
}))
vi.mock('@/src/lib/i18n', () => ({
  default: { language: 'en-US' },
  initI18n: () => layout.initializeLanguage(),
}))
vi.mock('@/src/lib/display-preferences', async (importOriginal) => {
  const actual = await importOriginal<typeof DisplayPreferencesModule>()
  return {
    ...actual,
    loadNativeDisplayPreferences: () =>
      layout.loadDisplay?.() ?? actual.loadNativeDisplayPreferences(),
  }
})
vi.mock('@/src/lib/background-task', () => ({
  registerRitualBackgroundTaskAsync: () => Promise.resolve(),
}))
// Story CC-7.7 D6: the stack's transitions follow the OS reduced-motion setting.
vi.mock('@/src/hooks/use-reduced-motion', () => ({
  useReducedMotion: () => layout.reduceMotion,
}))
vi.mock('@/src/hooks/use-accessibility-announcer', () => ({
  AccessibilityAnnouncerProvider: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/src/theme/theme-context', () => ({
  AppThemeProvider: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/src/lib/native-session', () => ({
  startNativeSession: () => {
    layout.widgetSteps.push('session')
    return Promise.resolve(() => undefined)
  },
}))
vi.mock('@/src/lib/widget-sign-out', () => ({
  clearWidgetsWhenMemberLeaves: () => {
    layout.widgetSteps.push('watch')
    return () => undefined
  },
  clearWidgetsIfSignedOut: () => {
    layout.widgetSteps.push('check')
    return layout.checkWidgets()
  },
}))
vi.mock('@/src/lib/widget-share', async (importOriginal) => ({
  ...(await importOriginal<typeof WidgetShare>()),
  connectWatch: () => {
    layout.widgetSteps.push('connect watch')
  },
}))
vi.mock('@/src/lib/native-notifications', () => ({
  startNativeNotifications: () => Promise.resolve(() => undefined),
}))
vi.mock('@/src/lib/native-notification-fixture', () => ({
  startNativeNotificationFixture: () => Promise.resolve(() => undefined),
}))

import { Appearance, Platform } from 'react-native'
import RootLayout from '@/app/_layout'
import type * as WidgetShare from '@/src/lib/widget-share'
import { renderStackTopBar, tabsAnchorListeners } from '@/src/components/app-top-bar'
import { updateNativeDisplayPreferences } from '@/src/lib/display-preferences'
import { getSavedSettings, saveSettings } from '@/src/lib/settings-storage'

const originalOS = Platform.OS
function setOS(os: string) {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: os })
}

/** Lets the startup promises settle and the browser dispatch any unhandledrejection. */
async function settleTasks() {
  for (let turn = 0; turn < 3; turn += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

async function mountLayout() {
  await render(<RootLayout />)
  await waitFor(() => expect(layout.screens.length).toBeGreaterThan(0))
  // On a native OS the layout subscribes to notifications through a dynamic import. A test
  // that ends first leaves that import to settle after the file's mocks are gone, and the
  // layout then logs "listener unavailable" against no test.
  const expectedListeners = Platform.OS === 'web' ? 0 : 1
  await waitFor(() => expect(layout.notificationListeners).toBe(expectedListeners))
}

describe('RootLayout startup', () => {
  it('loads the foreground notification policy before rendering the root', () => {
    expect(layout.notificationListeners).toBe(0)
    expect(layout.policy.loads).toBe(1)
    expect(layout.policy.handler?.handleNotification).toBeTypeOf('function')
  })
  it('does not load Expo Notifications when the native policy starts in Android Expo Go', async () => {
    const ownership = Object.getOwnPropertyDescriptor(Constants, 'appOwnership')!
    setOS('android')
    Object.defineProperty(Constants, 'appOwnership', {
      configurable: true,
      value: AppOwnership.Expo,
    })
    const before = layout.policy.loads
    try {
      // Evaluate the real native module again for the Android startup context.
      await layout.loadNativePolicy(() =>
        vi.importActual('@/src/lib/native-notification-policy.native?android-expo-go')
      )
      expect(layout.policy.loads).toBe(before)
    } finally {
      Object.defineProperty(Constants, 'appOwnership', ownership)
    }
  })
  beforeEach(() => {
    layout.screens.length = 0
    layout.stackOptions.length = 0
    layout.reduceMotion = false
    layout.statusBars.length = 0
    layout.activityStatusBarAvailable = false
    layout.activityStatusBarWrites.length = 0
    layout.sweepCalls = 0
    layout.cleanupCalls = 0
    layout.notificationListeners = 0
    layout.widgetSteps.length = 0
    layout.checkWidgets = () => Promise.resolve()
    layout.startupResult = () => Promise.resolve()
    layout.initializeLanguage = () => Promise.resolve()
    layout.loadDisplay = undefined
    layout.pathname = '/'
    layout.trackedScreens.length = 0
    setOS(originalOS)
  })

  afterEach(() => {
    setOS(originalOS)
  })

  it('U-SHARE-LEASE runs the share handoff age sweep and the orphan save cleanup once at mount', async () => {
    await mountLayout()

    expect(layout.sweepCalls).toBe(1)
    expect(layout.cleanupCalls).toBe(1)
  })

  it('watches for a member leaving, and checks the widgets once the session is restored', async () => {
    await mountLayout()
    await waitFor(() => expect(layout.widgetSteps).toContain('check'))
    expect(layout.widgetSteps[0]).toBe('watch')
    expect(layout.widgetSteps.indexOf('session')).toBeLessThan(
      layout.widgetSteps.indexOf('check')
    )
  })

  it('connects the watch only once an ended session has been cleared', async () => {
    let cleared: () => void = () => undefined
    layout.checkWidgets = () => new Promise((resolve) => (cleared = resolve))
    await mountLayout()
    await waitFor(() => expect(layout.widgetSteps).toContain('check'))
    expect(layout.widgetSteps).not.toContain('connect watch')
    cleared()
    await waitFor(() => expect(layout.widgetSteps.at(-1)).toBe('connect watch'))
  })

  it('keeps the saved outfit from the watch when the session cannot be checked', async () => {
    layout.checkWidgets = () => Promise.reject(new Error('offline'))
    await mountLayout()
    await waitFor(() => expect(layout.widgetSteps).toContain('check'))
    await settleTasks()
    expect(layout.widgetSteps).not.toContain('connect watch')
  })

  it('U-SHARE-LEASE a rejecting startup sweep raises no unhandled rejection', async () => {
    layout.startupResult = () => Promise.reject(new Error('startup sweep down'))
    const unhandled = vi.fn()
    window.addEventListener('unhandledrejection', unhandled)
    try {
      await mountLayout()
      expect(layout.sweepCalls).toBe(1)
      expect(layout.cleanupCalls).toBe(1)
      await settleTasks()
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      window.removeEventListener('unhandledrejection', unhandled)
    }
  })

  it.each([
    ['ios', false],
    ['android', true],
  ])(
    'the modal screen has an empty title and on %s headerShown is %s',
    async (os, shown) => {
      setOS(os)
      await mountLayout()

      const modal = layout.screens.filter((screen) => screen.name === 'modal').at(-1)
      expect(modal?.options).toMatchObject({
        presentation: 'modal',
        title: '',
        headerShown: shown,
      })
    }
  )

  // P2-9: the `default` animation ignores animationDuration (UIKit push on iOS, 450 ms tween
  // XML on Android API 33+); `fade` ships 150 ms on Android and honors 200 ms on iOS.
  it.each(['ios', 'android'])(
    '7.7-NAT-005 gives the %s root stack the bounded fade transition while motion is on',
    async (os) => {
      setOS(os)
      await mountLayout()

      expect(layout.stackOptions.at(-1)).toMatchObject({
        animationDuration: 200,
        animation: 'fade',
      })
    }
  )

  it.each([
    ['ios', 'default'],
    ['android', undefined],
  ])(
    '7.7-NAT-005 the %s modal route keeps its platform presentation while motion is on',
    async (os, animation) => {
      setOS(os)
      await mountLayout()

      const modal = layout.screens.filter((screen) => screen.name === 'modal').at(-1)
      // iOS keeps the system page sheet (D6 exception); `fade` would cross-dissolve it.
      // Android draws the route as a stack screen and inherits the 150 ms fade.
      expect(modal).toBeDefined()
      expect(modal?.options?.animation).toBe(animation)
    }
  )

  it.each(['ios', 'android'])(
    '7.7-NAT-005 turns %s root stack and modal transitions off under reduced motion',
    async (os) => {
      setOS(os)
      layout.reduceMotion = true
      await mountLayout()

      expect(layout.stackOptions.at(-1)).toMatchObject({
        animationDuration: 200,
        animation: 'none',
      })
      const modal = layout.screens.filter((screen) => screen.name === 'modal').at(-1)
      expect(modal?.options).not.toHaveProperty('animation')
    }
  )

  it('mounts one root status bar that follows the OS scheme', async () => {
    await mountLayout()

    expect(layout.statusBars.length).toBeGreaterThan(0)
    expect(layout.statusBars.every((props) => props.style === 'auto')).toBe(true)
  })

  it('uses light status bar icons for a forced dark app appearance', async () => {
    await expect(updateNativeDisplayPreferences({ appearance: 'dark' })).resolves.toBe(
      true
    )
    try {
      await mountLayout()
      expect(layout.statusBars.at(-1)).toMatchObject({ style: 'light' })
    } finally {
      await updateNativeDisplayPreferences({ appearance: 'system' })
    }
  })

  // CC-6.15d: RN 0.86 broadcasts even same-prop StatusBar rerenders to a focused Dialog.
  it('writes Android Activity style only when effective appearance changes', async () => {
    await expect(updateNativeDisplayPreferences({ appearance: 'light' })).resolves.toBe(
      true
    )
    setOS('android')
    layout.activityStatusBarAvailable = true
    try {
      const view = await render(<RootLayout />)
      await waitFor(() => expect(layout.activityStatusBarWrites).toEqual([true]))
      layout.pathname = '/settings-language'
      await view.rerender(<RootLayout />)
      expect(layout.activityStatusBarWrites).toEqual([true])
      await expect(updateNativeDisplayPreferences({ appearance: 'dark' })).resolves.toBe(
        true
      )
      await waitFor(() => expect(layout.activityStatusBarWrites).toEqual([true, false]))
      expect(layout.statusBars).toEqual([])
    } finally {
      setOS(originalOS)
      await updateNativeDisplayPreferences({ appearance: 'system' })
    }
  })

  // Story 6.15b: React Native 0.83 takes 'unspecified' for "follow the system"; null is no
  // longer in its type, and the native module reads it as no override only by accident.
  it.each([
    ['android', 'system', 'unspecified'],
    ['ios', 'system', 'unspecified'],
    ['android', 'dark', 'dark'],
    ['ios', 'light', 'light'],
  ] as const)(
    'on %s hands the %s app appearance to the native scheme as %s',
    async (os, choice, scheme) => {
      const setColorScheme = vi.fn()
      const appearance = Appearance as { setColorScheme?: unknown }
      const original = Object.getOwnPropertyDescriptor(appearance, 'setColorScheme')
      Object.defineProperty(appearance, 'setColorScheme', {
        configurable: true,
        value: setColorScheme,
      })
      await expect(updateNativeDisplayPreferences({ appearance: choice })).resolves.toBe(
        true
      )
      setOS(os)
      try {
        await mountLayout()
        await waitFor(() => expect(setColorScheme).toHaveBeenLastCalledWith(scheme))
        expect(setColorScheme).not.toHaveBeenCalledWith(null)
      } finally {
        await updateNativeDisplayPreferences({ appearance: 'system' })
        if (original) Object.defineProperty(appearance, 'setColorScheme', original)
        else delete appearance.setColorScheme
      }
    }
  )

  it('waits for saved display settings when language initialization fails', async () => {
    let finishLoad: () => void = () => undefined
    const load = new Promise<void>((resolve) => {
      finishLoad = resolve
    })
    const failure = new Error('Language initialization failed')
    layout.loadDisplay = () => load
    layout.initializeLanguage = () => Promise.reject(failure)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      await render(<RootLayout />)
      await settleTasks()
      expect(layout.screens).toHaveLength(0)
      finishLoad()
      await waitFor(() => expect(layout.screens.length).toBeGreaterThan(0))
      expect(warn).toHaveBeenCalledWith(
        '[i18n] unable to initialize localization',
        failure
      )
    } finally {
      finishLoad()
      warn.mockRestore()
    }
  })

  it('keeps stored locale and units when a partial update cannot read the document', async () => {
    const key = 'couture-cast-settings.json'
    const startingValue = localStorage.getItem(key)
    localStorage.removeItem(key)
    try {
      await expect(saveSettings({ locale: 'de-DE', temperatureUnit: 'F' })).resolves.toBe(
        true
      )
      const saved = localStorage.getItem(key)
      expect(saved).not.toBeNull()
      const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => {
        throw new Error('Read failed')
      })
      try {
        await expect(saveSettings({ appearance: 'dark' })).resolves.toBe(false)
      } finally {
        read.mockRestore()
      }
      expect(localStorage.getItem(key)).toBe(saved)
      await expect(saveSettings({ appearance: 'dark' })).resolves.toBe(true)
      await expect(getSavedSettings()).resolves.toMatchObject({
        appearance: 'dark',
        locale: 'de-DE',
        temperatureUnit: 'F',
      })
    } finally {
      if (startingValue === null) localStorage.removeItem(key)
      else localStorage.setItem(key, startingValue)
    }
  })

  it.each(['{', '', 'null'])(
    'recovers preferences from malformed stored content %j',
    async (raw) => {
      const key = 'couture-cast-settings.json'
      const startingValue = localStorage.getItem(key)
      localStorage.setItem(key, raw)
      try {
        await expect(saveSettings({ appearance: 'dark' })).resolves.toBe(true)
        await expect(getSavedSettings()).resolves.toEqual({
          appearance: 'dark',
          locale: null,
          localeSyncPending: false,
        })
      } finally {
        if (startingValue === null) localStorage.removeItem(key)
        else localStorage.setItem(key, startingValue)
      }
    }
  )

  // Story 6.16 D10: the guest preview and its review are never recorded as screens.
  it.each(['/preview', '/preview-continue'])(
    'sends no screen view for %s',
    async (pathname) => {
      layout.pathname = pathname
      await mountLayout()
      expect(layout.trackedScreens).toEqual([])
      expect(
        layout.screens.find((screen) => screen.name === 'preview')?.options
      ).toMatchObject({
        title: 'Sample looks',
      })
    }
  )

  it('[P0] [7.11-NAT-021] titles Style and the guardian and teen dashboards under the shared stack top bar', async () => {
    await mountLayout()

    // The translation double returns the key, so each title names its catalog entry.
    const title = (name: string) =>
      layout.screens.filter((screen) => screen.name === name).at(-1)?.options?.title
    expect(title('settings-account')).toBe('settings.profile.account')
    expect(title('settings-premium')).toBe('settings.profile.premium')
    expect(title('settings-language')).toBe('display.title')
    expect(title('settings-about')).toBe('settings.profile.about')
    expect(title('settings-style')).toBe('settings.profile.style')
    expect(title('guardian-dashboard')).toBe('guardian.dashboard.title')
    expect(title('teen-dashboard')).toBe('teen.dashboard.title')
    expect(title('wardrobe-capsules')).toBe('wardrobe.capsules.title')
    expect(title('notification-settings')).toBe('community.notifications.title')
    expect(title('locations')).toBe('settings.profile.places')
    // None of them hides its header or its back control.
    for (const name of [
      'settings-account',
      'locations',
      'settings-style',
      'settings-premium',
      'notification-settings',
      'settings-language',
      'settings-about',
      'guardian-dashboard',
      'teen-dashboard',
    ]) {
      const options = layout.screens
        .filter((screen) => screen.name === name)
        .at(-1)?.options
      expect(options?.headerShown, `${name} header`).not.toBe(false)
      expect(options?.headerBackVisible, `${name} back`).not.toBe(false)
    }
    expect(layout.stackOptions.at(-1)?.header).toBe(renderStackTopBar)
    expect(
      layout.screens.filter((screen) => screen.name === '(tabs)').at(-1)
    ).toMatchObject({ listeners: tabsAnchorListeners })
  })

  it('[P1] [7.12-NAT-020] registers the saved look screen untitled under the shared top bar, with back', async () => {
    await mountLayout()

    const options = layout.screens
      .filter((screen) => screen.name === 'saved-look/[savedLookId]')
      .at(-1)?.options
    // Untitled until the screen reads the look; gone and signed out stay untitled (TEA P6).
    expect(options?.title).toBe('')
    expect(options?.headerShown, 'saved look header').not.toBe(false)
    expect(options?.headerBackVisible, 'saved look back').not.toBe(false)
    // D11: `planner` is a redirect to Looks on Plan, so the stack titles no planner screen.
    expect(layout.screens.some((screen) => screen.name === 'planner')).toBe(false)
    expect(layout.stackOptions.at(-1)?.header).toBe(renderStackTopBar)
  })

  it('still sends screen views elsewhere', async () => {
    layout.pathname = '/settings'
    await mountLayout()
    expect(layout.trackedScreens).toEqual(['/settings'])
  })
})
