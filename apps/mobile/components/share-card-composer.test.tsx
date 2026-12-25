// Learning path Step 48: Safe branded share-card export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-48-safe-branded-share-card-export
import type * as ReactNativeModule from 'react-native'
import type * as EdgeToEdgeModalModule from './edge-to-edge-modal'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { ResponseError, type PrepareShareCardInput } from '@couture/api-client'
import { supportedLocales } from '@couture/api-client/contracts/http'
import { preparedShareCardFixture as card } from '@couture/api-client/testing/share-card-fixture'
import i18n from '@/src/lib/i18n'
const loadMocks = vi.hoisted(() => {
  // Expo packages read process.env.EXPO_OS when they load; the suite default is 'web'.
  process.env.EXPO_OS = 'ios'
  return () =>
    import('./share-card-composer.test-boundary.js').then(
      ({ composerMocks }) => composerMocks
    )
})
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }))
// The Android status-bar stack is a native window concern; Story 6.9 cases simulate Android.
vi.mock('@/src/lib/use-share-card-status-bar', () => ({
  useShareCardStatusBar: (open: boolean) => open,
}))
vi.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en', regionCode: 'US' }],
}))
// Every mock below reads the shared boundary in share-card-composer.test-boundary.ts.
vi.mock('@/src/lib/mobile-auth', async () => (await loadMocks()).mobileAuth())
vi.mock('@/src/lib/share-cards', async () => (await loadMocks()).shareCards())
// Story 6.9: the real share flow runs against a mocked file system, digest and module.
vi.mock('@/src/lib/share-card-share', () =>
  vi.importActual('../src/lib/share-card-share.native')
)
vi.mock('../modules/share-card-native-share', async () =>
  (await loadMocks()).nativeShare()
)
vi.mock('@/src/analytics/mobile-analytics', async () => (await loadMocks()).analytics())
vi.mock('expo-file-system/legacy', async () => (await loadMocks()).fileSystem())
vi.mock('expo-crypto', async () => (await loadMocks()).crypto())
vi.mock('@/src/lib/share-card-save', async () => (await loadMocks()).save())
vi.mock('@/src/lib/accessibility-focus', async () =>
  (await loadMocks()).accessibilityFocusHandles()
)
vi.mock('../modules/accessibility-focus', async () =>
  (await loadMocks()).accessibilityFocusModule()
)
vi.mock('./edge-to-edge-modal', async (original) =>
  (await loadMocks()).modal(await original<typeof EdgeToEdgeModalModule>())
)
vi.mock('react-native', async (original) =>
  (await loadMocks()).reactNative(await original<typeof ReactNativeModule>())
)
import { Platform } from 'react-native'
import {
  commitShareCardSave,
  nativeShareCardSavePending,
  liveShareCardFiles,
} from '@/src/lib/share-card-save-operations'
import { drainMacrotask } from '@/src/test-utils/drain-macrotask'
import {
  boundary,
  changeIdentity,
  deferred,
  Harness,
  installComposerHooks,
  ready,
  setOS,
} from './share-card-composer.test-support'

installComposerHooks()
describe('share-card composer lifecycle', () => {
  it('simulates iOS for Expo packages as well as react-native', () => {
    // Expo packages read process.env.EXPO_OS when they load; the suite default is 'web'.
    expect(process.env.EXPO_OS).toBe('ios')
    expect(Platform.OS).toBe('ios')
  })
  // iOS run 43773613293: an Image given only a label stayed out of the accessibility tree, so
  // VoiceOver never read the card. The preview is one image element named by its drawn text; the
  // picture inside carries no name of its own.
  it('U-A11Y: the preview is one image element named by the card text', async () => {
    render(<Harness />)
    const preview = await ready()
    expect(screen.getByRole('img', { name: card.accessibilityLabel })).toBe(preview)
    expect(preview).toHaveAttribute('data-testid', 'share-card-preview-loaded')
    const picture = screen.getByTestId('share-card-preview-image')
    expect(preview.contains(picture)).toBe(true)
    expect(picture).not.toHaveAttribute('aria-label')
    expect(
      screen.getAllByRole('img').filter((each) => each.getAttribute('aria-label'))
    ).toEqual([preview])
  })
  it('U-SAVE U-A11Y: loaded image and explicit permission precede final save authorization; native resolution owns success', async () => {
    const native = deferred<void>()
    boundary.save.mockReturnValue(native.promise)
    render(<Harness />)
    expect(screen.getByTestId('share-card-save')).toHaveAttribute('aria-disabled', 'true')
    await ready()
    await userEvent.click(screen.getByTestId('share-card-save'))
    await waitFor(() => expect(boundary.save).toHaveBeenCalledOnce())
    expect(boundary.permission).toHaveBeenCalledWith(true)
    expect(screen.getByTestId('share-card-watermark')).toHaveAttribute(
      'aria-disabled',
      'true'
    )
    expect(boundary.prepare.mock.calls[1]?.[0]).toMatchObject({
      purpose: 'save',
      expectedSha256: card.sha256,
    })
    expect(screen.queryByText(i18n.t('shareCard.saved'))).not.toBeInTheDocument()
    native.resolve()
    expect(await screen.findByText(i18n.t('shareCard.saved'))).toBeInTheDocument()
    expect(screen.getByTestId('share-card-watermark')).not.toHaveAttribute(
      'aria-disabled',
      'true'
    )
    await waitFor(() =>
      expect(
        boundary.announce.mock.calls.filter(
          ([text]) => text === i18n.t('shareCard.saved')
        )
      ).toEqual([[i18n.t('shareCard.saved'), { queue: true }]])
    )
    expect(boundary.focus).toHaveBeenCalledWith(41)
  })
  it('M3: the real manager keeps this save on Saving without moving focus to Cancel', async () => {
    const native = deferred<void>()
    boundary.save.mockImplementation((_card, _signal, _isCurrent, owner) =>
      commitShareCardSave({
        fileUri: 'cc68-own-save.png',
        owner,
        save: () => native.promise,
        cleanup: () => Promise.resolve(),
      })
    )
    render(<Harness />)
    await ready()
    await userEvent.click(screen.getByTestId('share-card-save'))
    await waitFor(() => expect(nativeShareCardSavePending()).toBe(true))
    try {
      expect(screen.getByText(i18n.t('shareCard.saving'))).toBeInTheDocument()
      expect(
        screen.queryByText(i18n.t('shareCard.finishingSave'))
      ).not.toBeInTheDocument()
      expect(boundary.focus).not.toHaveBeenCalledWith(44)
    } finally {
      await act(async () => {
        native.resolve()
        await native.promise
      })
    }
  })
  it('U-A11Y: modal show keeps Cancel focused when reopening an older committed save', async () => {
    const native = deferred<void>()
    boundary.save.mockImplementation((_card, _signal, _isCurrent, owner) =>
      commitShareCardSave({
        fileUri: 'cc68-reopen-modal-focus.png',
        owner,
        save: () => native.promise,
        cleanup: () => Promise.resolve(),
      })
    )
    render(<Harness />)
    await ready()
    await userEvent.click(screen.getByTestId('share-card-save'))
    await waitFor(() => expect(nativeShareCardSavePending()).toBe(true))
    try {
      await userEvent.click(screen.getByTestId('share-card-cancel'))
      boundary.focus.mockClear()
      await userEvent.click(screen.getByText('Reopen'))
      expect(
        await screen.findByText(i18n.t('shareCard.finishingSave'))
      ).toBeInTheDocument()
      await waitFor(() => expect(boundary.focus).toHaveBeenLastCalledWith(44))
    } finally {
      await act(async () => {
        native.resolve()
        await native.promise
      })
    }
  })
  // Main run 44076358778 (android36-controls): the reopened composer moved TalkBack to Cancel
  // once, TalkBack's own first focus in the new dialog window then took the title, and "Old save
  // focuses its Cancel recovery control" timed out. Android asks for Cancel through the move that
  // waits for that placement, once, and a request made before the dialog's nodes exist is retried
  // when the dialog shows instead of being marked done.
  it.each([
    ['exist before the dialog shows', true],
    ['exist only once the dialog shows', false],
  ] as const)(
    'U-A11Y: Android reopen with an older committed save asks for Cancel after TalkBack placement when its nodes %s',
    async (_when, nodesBeforeShow) => {
      setOS('android')
      const native = deferred<void>()
      boundary.save.mockImplementation((_card, _signal, _isCurrent, owner) =>
        commitShareCardSave({
          fileUri: `cc68-reopen-android-focus-${nodesBeforeShow}.png`,
          owner,
          save: () => native.promise,
          cleanup: () => Promise.resolve(),
        })
      )
      render(<Harness />)
      await ready()
      await userEvent.click(screen.getByTestId('share-card-save'))
      await waitFor(() => expect(nativeShareCardSavePending()).toBe(true))
      try {
        await userEvent.click(screen.getByTestId('share-card-cancel'))
        boundary.nodesBeforeShow = nodesBeforeShow
        boundary.focus.mockClear()
        boundary.placement.mockClear()
        await userEvent.click(screen.getByText('Reopen'))
        expect(
          await screen.findByText(i18n.t('shareCard.finishingSave'))
        ).toBeInTheDocument()
        await waitFor(() => expect(boundary.placement.mock.calls).toEqual([[44]]))
        await act(drainMacrotask)
        expect(boundary.placement.mock.calls).toEqual([[44]])
        // No single-shot move to Cancel or the title races TalkBack's own placement.
        expect(boundary.focus.mock.calls).toEqual([])
      } finally {
        await act(async () => {
          native.resolve()
          await native.promise
        })
      }
    }
  )
  it('keeps the Android watermark switch readable on the cream sheet', async () => {
    const luminance = (color: string) => {
      const [red, green, blue] = color
        .match(/[\d.]+/g)!
        .slice(0, 3)
        .map((part) => Number(part) / 255)
        .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4))
      return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!
    }
    const sheet = luminance('rgb(247, 243, 232)')
    setOS('android')
    render(<Harness />)
    await ready()
    await userEvent.click(screen.getByTestId('share-card-watermark'))
    // The web switch draws the track first and the thumb second, as Android does.
    const thumb = screen
      .getByTestId('share-card-watermark')
      .querySelector('input')!.previousElementSibling!
    // The computed colour is still fading from the other state's.
    const color = (thumb as HTMLElement).style.backgroundColor
    expect((sheet + 0.05) / (luminance(color) + 0.05)).toBeGreaterThanOrEqual(3)
  })

  it('L5: reopening an older committed save re-enables the watermark after settlement', async () => {
    const native = deferred<void>()
    boundary.save.mockImplementation((_card, _signal, _isCurrent, owner) =>
      commitShareCardSave({
        fileUri: 'cc68-reopen-watermark.png',
        owner,
        save: () => native.promise,
        cleanup: () => Promise.resolve(),
      })
    )
    render(<Harness />)
    await ready()
    await userEvent.click(screen.getByTestId('share-card-save'))
    await waitFor(() => expect(nativeShareCardSavePending()).toBe(true))
    await userEvent.click(screen.getByTestId('share-card-cancel'))
    await userEvent.click(screen.getByText('Reopen'))
    await act(async () => {
      native.resolve()
      await native.promise
    })
    await waitFor(() => expect(nativeShareCardSavePending()).toBe(false))
    expect(screen.getByTestId('share-card-watermark')).not.toHaveAttribute(
      'aria-disabled',
      'true'
    )
    await userEvent.click(screen.getByTestId('share-card-watermark'))
    expect(screen.getByTestId('share-card-watermark')).toHaveAttribute(
      'aria-checked',
      'false'
    )
  })
  it.each([
    ['render', 'render'],
    ['invalid_file', 'render'],
    ['finishingSave', 'finishingSave'],
  ])('L4: native %s retains its precise recovery message', async (failure, key) => {
    boundary.save.mockRejectedValueOnce(new Error(failure))
    render(<Harness />)
    await ready()
    await userEvent.click(screen.getByTestId('share-card-save'))
    expect(await screen.findByText(i18n.t(`shareCard.${key}`))).toBeInTheDocument()
    expect(screen.queryByText(i18n.t('shareCard.storage'))).not.toBeInTheDocument()
  })
  it('L4: a native rejection uses its stable code when the message contains context', async () => {
    boundary.save.mockRejectedValueOnce(
      Object.assign(new Error('The original PNG was rejected'), { code: 'invalid_file' })
    )
    render(<Harness />)
    await ready()
    await userEvent.click(screen.getByTestId('share-card-save'))
    expect(await screen.findByText(i18n.t('shareCard.render'))).toBeInTheDocument()
  })
  it.each([true, false])(
    'L4: Android ERR_PERMISSIONS rechecks canAskAgain=%s',
    async (canAskAgain) => {
      boundary.permission
        .mockResolvedValueOnce({ granted: true, canAskAgain: true })
        .mockResolvedValueOnce({ granted: false, canAskAgain })
      boundary.save.mockRejectedValueOnce(
        Object.assign(new Error('Missing MEDIA_LIBRARY write permission.'), {
          code: 'ERR_PERMISSIONS',
        })
      )
      render(<Harness />)
      await ready()
      await userEvent.click(screen.getByTestId('share-card-save'))
      expect(
        await screen.findByText(
          i18n.t(`shareCard.${canAskAgain ? 'permissionDenied' : 'permissionPermanent'}`)
        )
      ).toBeInTheDocument()
      expect(boundary.permission).toHaveBeenLastCalledWith(false)
    }
  )
  it('L4: a plain storage failure with permission words stays storage', async () => {
    boundary.save.mockRejectedValueOnce(
      new Error('Missing MEDIA_LIBRARY write permission.')
    )
    render(<Harness />)
    await ready()
    await userEvent.click(screen.getByTestId('share-card-save'))
    expect(await screen.findByText(i18n.t('shareCard.storage'))).toBeInTheDocument()
    expect(boundary.permission).toHaveBeenCalledTimes(1)
  })
  it.each([true, false])(
    'L4: native permission denial rechecks canAskAgain=%s',
    async (canAskAgain) => {
      boundary.permission
        .mockResolvedValueOnce({ granted: true, canAskAgain: true })
        .mockResolvedValueOnce({ granted: false, canAskAgain })
      boundary.save.mockRejectedValueOnce(new Error('permission_denied'))
      render(<Harness />)
      await ready()
      await userEvent.click(screen.getByTestId('share-card-save'))
      expect(
        await screen.findByText(
          i18n.t(`shareCard.${canAskAgain ? 'permissionDenied' : 'permissionPermanent'}`)
        )
      ).toBeInTheDocument()
      expect(boundary.permission).toHaveBeenLastCalledWith(false)
    }
  )
  it('L3: European Portuguese uses Guardar in the live composer', async () => {
    await i18n.changeLanguage('pt-PT')
    render(<Harness />)
    await ready()
    expect(screen.getByTestId('share-card-save')).toHaveTextContent(
      'Guardar nas Fotografias'
    )
  })
  it('U-A11Y-CANCEL: dismissal restores the invoking control once after its modal closes', async () => {
    const restore = vi.fn()
    render(<Harness restore={restore} />)
    await ready()
    await userEvent.click(screen.getByTestId('share-card-cancel'))
    await waitFor(() => expect(restore).toHaveBeenCalledOnce())
    expect(screen.queryByTestId('share-card-title')).not.toBeInTheDocument()
    await act(async () => {
      await Promise.resolve()
    })
    expect(restore).toHaveBeenCalledOnce()
  })
  it('U-PERMISSION-DENIED U-PERMISSION-PERMANENT: denied retry retains preview; settings return checks without saving', async () => {
    boundary.permission.mockResolvedValue({ granted: false, canAskAgain: true })
    render(<Harness />)
    await ready()
    await userEvent.click(screen.getByTestId('share-card-save'))
    expect(
      await screen.findByText(i18n.t('shareCard.permissionDenied'))
    ).toBeInTheDocument()
    expect(boundary.prepare).toHaveBeenCalledOnce()
    expect(boundary.save).not.toHaveBeenCalled()
    await waitFor(() =>
      expect(screen.getByTestId('share-card-save')).not.toHaveAttribute(
        'aria-disabled',
        'true'
      )
    )
    boundary.permission.mockResolvedValue({ granted: false, canAskAgain: false })
    await userEvent.click(screen.getByTestId('share-card-save'))
    expect(
      await screen.findByText(i18n.t('shareCard.permissionPermanent'))
    ).toBeInTheDocument()
    await waitFor(() => expect(boundary.appState.size).toBe(1))
    await userEvent.click(screen.getByText(i18n.t('shareCard.openSettings')))
    expect(boundary.settings).toHaveBeenCalledOnce()
    boundary.permission.mockResolvedValue({ granted: true, canAskAgain: true })
    await act(async () => {
      boundary.appState.forEach((listener) => listener('active'))
      await Promise.resolve()
    })
    await waitFor(() => expect(boundary.permission).toHaveBeenLastCalledWith(false))
    expect(boundary.save).not.toHaveBeenCalled()
    expect(screen.getByTestId('share-card-preview-loaded')).toBeInTheDocument()
  })
  it('U-REVALIDATE: consent changes during a deferred OS permission dialog block import after grant', async () => {
    const permission = deferred<{ granted: boolean; canAskAgain: boolean }>()
    boundary.permission.mockReturnValue(permission.promise)
    render(<Harness />)
    await ready()
    await userEvent.click(screen.getByTestId('share-card-save'))
    expect(boundary.prepare).toHaveBeenCalledOnce()
    boundary.prepare.mockRejectedValueOnce(
      new ResponseError(new Response('{}', { status: 403 }))
    )
    permission.resolve({ granted: true, canAskAgain: true })
    expect(
      await screen.findByText(i18n.t('shareCard.sourceUnavailable'))
    ).toBeInTheDocument()
    expect(boundary.save).not.toHaveBeenCalled()
  })
  it.each(['close', 'identity'])(
    'U-IDENTITY U-PENDING-FILE: %s then returning to same composition suppresses old native completion',
    async (reason) => {
      const native = deferred<void>()
      boundary.save.mockImplementation(() =>
        commitShareCardSave({
          fileUri: 'cc68-composer.png',
          save: () => native.promise,
          cleanup: () => Promise.resolve(),
        })
      )
      render(<Harness />)
      await ready()
      await userEvent.click(screen.getByTestId('share-card-save'))
      await waitFor(() => expect(boundary.save).toHaveBeenCalledOnce())
      if (reason === 'close') {
        await userEvent.click(screen.getByTestId('share-card-cancel'))
        await userEvent.click(screen.getByText('Reopen'))
      } else {
        changeIdentity('member-b')
        changeIdentity('member-a')
      }
      expect(
        await screen.findByText(i18n.t('shareCard.finishingSave'))
      ).toBeInTheDocument()
      native.resolve()
      await waitFor(() =>
        expect(
          screen.queryByText(i18n.t('shareCard.finishingSave'))
        ).not.toBeInTheDocument()
      )
      expect(screen.queryByText(i18n.t('shareCard.saved'))).not.toBeInTheDocument()
      expect(screen.queryByText(i18n.t('shareCard.saving'))).not.toBeInTheDocument()
      expect(
        boundary.announce.mock.calls.some(([text]) => text === i18n.t('shareCard.saved'))
      ).toBe(false)
      expect(boundary.save).toHaveBeenCalledOnce()
    }
  )
  it.each([409, 404, 503])(
    'U-PREPARE-ERROR: final authorization%d retains preview and requires explicit recovery',
    async (status) => {
      render(<Harness />)
      await ready()
      boundary.prepare.mockRejectedValueOnce(
        new ResponseError(new Response('{}', { status }))
      )
      await userEvent.click(screen.getByTestId('share-card-save'))
      expect(
        await screen.findByText(
          i18n.t(
            `shareCard.${status === 409 ? 'previewChanged' : status === 404 ? 'sourceUnavailable' : 'render'}`
          )
        )
      ).toBeInTheDocument()
      expect(boundary.save).not.toHaveBeenCalled()
      await userEvent.click(
        screen.getByText(i18n.t(`shareCard.${status === 409 ? 'refresh' : 'retry'}`))
      )
      await waitFor(() => expect(boundary.prepare).toHaveBeenCalledTimes(3))
      expect(boundary.prepare.mock.calls[2]?.[0]).toMatchObject({ purpose: 'preview' })
    }
  )
  it('U-NATIVE-UNAVAILABLE: keeps loaded preview and disables Save before permission activation', async () => {
    boundary.available = false
    render(<Harness />)
    fireEvent.load(await screen.findByTestId('share-card-preview-image'))
    expect(
      screen.getByText(i18n.t('shareCard.nativeSaveUnavailable'))
    ).toBeInTheDocument()
    expect(screen.getByTestId('share-card-save')).toHaveAttribute('aria-disabled', 'true')
    // Playwright refuses to click an aria-disabled control; force models the user's tap anyway.
    await userEvent.click(screen.getByTestId('share-card-save'), { force: true })
    expect(boundary.permission).not.toHaveBeenCalled()
    expect(boundary.save).not.toHaveBeenCalled()
  })
  it('U-A11Y: iOS error announcements are immediate, deduplicated and identity scoped', async () => {
    boundary.permission.mockResolvedValue({ granted: false, canAskAgain: false })
    render(<Harness />)
    await ready()
    await userEvent.click(screen.getByTestId('share-card-save'))
    const text = i18n.t('shareCard.permissionPermanent')
    expect(await screen.findByText(text)).toBeInTheDocument()
    await waitFor(() =>
      expect(
        boundary.announce.mock.calls.filter(([message]) => message === text)
      ).toEqual([[text, { queue: false }]])
    )
    await userEvent.click(screen.getByText(i18n.t('shareCard.openSettings')))
    expect(
      boundary.announce.mock.calls.filter(([message]) => message === text)
    ).toHaveLength(1)
    changeIdentity('member-b')
    await waitFor(() => expect(screen.queryByText(text)).not.toBeInTheDocument())
    expect(
      boundary.announce.mock.calls.filter(([message]) => message === text)
    ).toHaveLength(1)
  })
  // CodeRabbit on PR 253: under the New Architecture iOS can hand back no numeric tag for a
  // mounted view. The missing-node retry belongs to Android's Finishing up; an iOS result with
  // a rendered target and no tag still announces once, as it did before that retry existed.
  it('U-A11Y: iOS announces a result once when its rendered focus target has no node handle', async () => {
    boundary.handles = false
    boundary.permission.mockResolvedValue({ granted: false, canAskAgain: false })
    render(<Harness />)
    await ready()
    await userEvent.click(screen.getByTestId('share-card-save'))
    const text = i18n.t('shareCard.permissionPermanent')
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.getByText(i18n.t('shareCard.openSettings'))).toBeInTheDocument()
    await waitFor(() =>
      expect(
        boundary.announce.mock.calls.filter(([message]) => message === text)
      ).toEqual([[text, { queue: false }]])
    )
    await act(drainMacrotask)
    expect(boundary.announce.mock.calls.filter(([message]) => message === text)).toEqual([
      [text, { queue: false }],
    ])
    expect(boundary.focus).not.toHaveBeenCalled()
  })
  it('M1: pending preparation keeps exact feedback through watermark OFF and ON without a response', async () => {
    boundary.prepare.mockReturnValue(new Promise(() => undefined))
    render(<Harness />)
    const preparing = i18n.t('shareCard.preparing')
    expect(await screen.findByText(preparing)).toBeInTheDocument()
    expect(boundary.prepare).toHaveBeenCalledTimes(1)
    for (const checked of ['false', 'true']) {
      await userEvent.click(screen.getByTestId('share-card-watermark'))
      expect(screen.getByTestId('share-card-watermark')).toHaveAttribute(
        'aria-checked',
        checked
      )
      expect(screen.getByText(preparing)).toBeInTheDocument()
      expect(screen.queryByTestId('share-card-preview-loaded')).not.toBeInTheDocument()
      expect(screen.queryByTestId('share-card-error')).not.toBeInTheDocument()
    }
    expect(boundary.prepare).toHaveBeenCalledTimes(3)
    const calls = boundary.prepare.mock.calls as [PrepareShareCardInput, AbortSignal][]
    expect(calls.map(([input]) => input.watermark)).toEqual([true, false, true])
    expect(calls.slice(0, 2).every(([, signal]) => signal.aborted)).toBe(true)
    expect(calls[2]![1].aborted).toBe(false)
  })
  it.each(supportedLocales)(
    'U-A11Y-PREPARING: %s posts its exact localized preparation announcement and title target',
    async (locale) => {
      await i18n.changeLanguage(locale)
      boundary.prepare.mockReturnValue(new Promise(() => undefined))
      render(<Harness />)
      const text = i18n.t('shareCard.preparing')
      expect(await screen.findByText(text)).toBeInTheDocument()
      await waitFor(() =>
        expect(
          boundary.announce.mock.calls.filter(([message]) => message === text)
        ).toEqual([[text, { queue: true }]])
      )
      expect(boundary.focus).toHaveBeenCalledWith(41)
    }
  )
  it.each(
    supportedLocales.flatMap((locale) =>
      // The modal show focuses the title (41); the result then moves focus to Save (42),
      // Retry (43), Open Settings (47) or Cancel (44). Unavailable moves nothing past the
      // title.
      (
        [
          ['saved', true, 42],
          ['storage', false, 43],
          ['offline', false, 43],
          ['permissionDenied', false, 43],
          ['permissionPermanent', false, 47],
          ['limited', true, 42],
          ['finishingSave', true, 44],
          ['nativeSaveUnavailable', false, null],
        ] as const
      ).map(([state, polite, focus]) => ({ locale, state, polite, focus }))
    )
  )(
    'U-A11Y: $locale $state posts its exact localized announcement with the correct queue',
    async ({ locale, state, polite, focus }) => {
      await i18n.changeLanguage(locale)
      if (state === 'nativeSaveUnavailable') boundary.available = false
      render(<Harness />)
      fireEvent.load(await screen.findByTestId('share-card-preview-image'))
      let pending: ReturnType<typeof deferred<void>> | undefined
      let committed: Promise<void> | undefined
      if (state === 'finishingSave') {
        pending = deferred<void>()
        committed = commitShareCardSave({
          fileUri: 'file:///owned-announcement.png',
          save: () => pending!.promise,
          cleanup: () => Promise.resolve(),
        })
      } else if (state !== 'nativeSaveUnavailable') {
        if (state === 'storage') boundary.save.mockRejectedValueOnce(new Error('storage'))
        if (state === 'offline')
          boundary.prepare.mockRejectedValueOnce(new Error('offline'))
        if (state === 'permissionDenied' || state === 'permissionPermanent')
          boundary.permission.mockResolvedValueOnce({
            granted: false,
            canAskAgain: state === 'permissionDenied',
          })
        if (state === 'limited')
          boundary.permission.mockResolvedValueOnce({
            granted: true,
            canAskAgain: true,
            accessPrivileges: 'limited',
          })
        await waitFor(() =>
          expect(screen.getByTestId('share-card-save')).not.toHaveAttribute(
            'aria-disabled',
            'true'
          )
        )
        await userEvent.click(screen.getByTestId('share-card-save'))
      }
      const key = state === 'limited' ? 'saved' : state
      const text = i18n.t(`shareCard.${key}`)
      try {
        expect(await screen.findByText(text)).toBeInTheDocument()
        await waitFor(() =>
          expect(
            boundary.announce.mock.calls.filter(([message]) => message === text)
          ).toEqual([[text, { queue: polite }]])
        )
        expect(boundary.focus.mock.calls).toEqual(
          focus === null ? [[41]] : [[41], [focus]]
        )
      } finally {
        pending?.resolve()
        await committed
      }
    }
  )
  it('U-OPTIONS: a delayed old image callback with an identical digest cannot enable a replacement presentation', async () => {
    render(<Harness />)
    await ready()
    const oldLoad = boundary.imageLoads.at(-1)!
    await userEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(boundary.prepare).toHaveBeenCalledTimes(2))
    await waitFor(() =>
      expect(screen.getByTestId('share-card-preview')).toBeInTheDocument()
    )
    act(() => oldLoad())
    expect(screen.getByTestId('share-card-save')).toHaveAttribute('aria-disabled', 'true')
    fireEvent.load(screen.getByTestId('share-card-preview-image'))
    await waitFor(() =>
      expect(screen.getByTestId('share-card-save')).not.toHaveAttribute(
        'aria-disabled',
        'true'
      )
    )
  })
  it('U-OPTIONS U-CANCEL: cached ON/OFF/ON remounts image and close/reopen requires fresh image load', async () => {
    render(<Harness />)
    const image = await ready()
    await userEvent.click(screen.getByRole('switch'))
    await userEvent.click(screen.getByRole('switch'))
    expect(screen.getByTestId('share-card-preview')).not.toBe(image)
    fireEvent.load(screen.getByTestId('share-card-preview-image'))
    await userEvent.click(screen.getByTestId('share-card-cancel'))
    await userEvent.click(screen.getByText('Reopen'))
    expect(screen.getByTestId('share-card-save')).toHaveAttribute('aria-disabled', 'true')
    expect(boundary.save).not.toHaveBeenCalled()
  })
  it('unmount after retained-preview reopen cancels current authorization before import', async () => {
    const held = deferred<typeof card>()
    const view = render(<Harness />)
    await ready()
    await userEvent.click(screen.getByTestId('share-card-cancel'))
    await userEvent.click(screen.getByText('Reopen'))
    await ready()
    boundary.prepare.mockReturnValueOnce(held.promise)
    await userEvent.click(screen.getByTestId('share-card-save'))
    await waitFor(() => expect(boundary.prepare).toHaveBeenCalledTimes(2))
    const signal = boundary.prepare.mock.calls[1]?.[1] as AbortSignal
    view.unmount()
    expect(signal.aborted).toBe(true)
    await act(async () => {
      held.resolve(card)
      await held.promise
    })
    expect(boundary.save).not.toHaveBeenCalled()
  })
  it('unmount retains committed native file and pending guard until actual settlement', async () => {
    const native = deferred<void>()
    boundary.save.mockImplementation(() =>
      commitShareCardSave({
        fileUri: 'cc68-unmounted-committed.png',
        save: () => native.promise,
        cleanup: () => Promise.resolve(),
      })
    )
    const view = render(<Harness />)
    await ready()
    await userEvent.click(screen.getByTestId('share-card-save'))
    await waitFor(() => expect(boundary.save).toHaveBeenCalledOnce())
    view.unmount()
    expect(nativeShareCardSavePending()).toBe(true)
    expect(liveShareCardFiles().has('cc68-unmounted-committed.png')).toBe(true)
    await act(async () => {
      native.resolve()
      await native.promise
    })
    await waitFor(() => expect(nativeShareCardSavePending()).toBe(false))
    expect(liveShareCardFiles().has('cc68-unmounted-committed.png')).toBe(false)
  })
  it('U-STORAGE: a storage rejection keeps the preview, reports once, and Retry needs a fresh save authorization', async () => {
    boundary.save.mockRejectedValueOnce(new Error('storage'))
    render(<Harness />)
    await ready()
    await userEvent.click(screen.getByTestId('share-card-save'))
    expect(await screen.findByText(i18n.t('shareCard.storage'))).toBeInTheDocument()
    expect(screen.getAllByText(i18n.t('shareCard.storage'))).toHaveLength(1)
    expect(screen.getByTestId('share-card-preview-loaded')).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('share-card-retry'))
    await ready()
    await userEvent.click(screen.getByTestId('share-card-save'))
    expect(await screen.findByText(i18n.t('shareCard.saved'))).toBeInTheDocument()
    const calls = boundary.prepare.mock.calls as [PrepareShareCardInput, AbortSignal][]
    expect(calls.map(([input]) => input.purpose)).toEqual([
      'preview',
      'save',
      'preview',
      'save',
    ])
    expect(calls[3]![0]).toMatchObject({ expectedSha256: card.sha256 })
    expect(boundary.permission).toHaveBeenCalledTimes(2)
    expect(boundary.save).toHaveBeenCalledTimes(2)
  })
  it.each(['preview', 'save'] as const)(
    'U-OFFLINE: an offline %s request recovers to a loaded preview for the same member',
    async (stage) => {
      if (stage === 'preview')
        boundary.prepare.mockRejectedValueOnce(new Error('offline'))
      render(<Harness />)
      if (stage === 'save') {
        await ready()
        boundary.prepare.mockRejectedValueOnce(new Error('offline'))
        await userEvent.click(screen.getByTestId('share-card-save'))
      }
      expect(await screen.findByText(i18n.t('shareCard.offline'))).toBeInTheDocument()
      expect(boundary.save).not.toHaveBeenCalled()
      await userEvent.click(screen.getByTestId('share-card-retry'))
      await ready()
      expect(screen.getByTestId('share-card-preview-loaded')).toBeInTheDocument()
      expect(screen.queryByText(i18n.t('shareCard.offline'))).not.toBeInTheDocument()
      await userEvent.click(screen.getByTestId('share-card-save'))
      expect(await screen.findByText(i18n.t('shareCard.saved'))).toBeInTheDocument()
      expect(boundary.save).toHaveBeenCalledExactlyOnceWith(
        card,
        expect.any(AbortSignal),
        expect.any(Function),
        expect.any(Object)
      )
    }
  )
  it('U-OPTIONS: a superseded ON preview that resolves after the newer OFF preview is dropped', async () => {
    const on = deferred<typeof card>()
    const off = deferred<typeof card>()
    const offCard = {
      ...card,
      sha256: 'f'.repeat(64),
      accessibilityLabel: 'Share card without watermark',
    }
    boundary.prepare
      .mockReturnValueOnce(on.promise)
      .mockReturnValueOnce(off.promise)
      .mockResolvedValueOnce(offCard)
    render(<Harness />)
    await waitFor(() => expect(boundary.prepare).toHaveBeenCalledOnce())
    await userEvent.click(screen.getByTestId('share-card-watermark'))
    await waitFor(() => expect(boundary.prepare).toHaveBeenCalledTimes(2))
    await act(async () => {
      off.resolve(offCard)
      await off.promise
    })
    expect(
      await screen.findByRole('img', { name: offCard.accessibilityLabel })
    ).toBeInTheDocument()
    // The mock ignores the abort signal, so the superseded ON response really arrives.
    await act(async () => {
      on.resolve(card)
      await on.promise
    })
    expect(
      screen.getByRole('img', { name: offCard.accessibilityLabel })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('img', { name: card.accessibilityLabel })
    ).not.toBeInTheDocument()
    await ready()
    await userEvent.click(screen.getByTestId('share-card-save'))
    expect(await screen.findByText(i18n.t('shareCard.saved'))).toBeInTheDocument()
    expect(boundary.prepare.mock.calls[2]?.[0]).toMatchObject({
      purpose: 'save',
      watermark: false,
      expectedSha256: offCard.sha256,
    })
    expect(boundary.save).toHaveBeenCalledOnce()
    expect(boundary.save.mock.calls[0]?.[0]).toBe(offCard)
  })
  it('U-SINGLE-WRITE: a second Save tap while saving writes once and shows Saving, never finishingSave', async () => {
    const native = deferred<void>()
    boundary.save.mockImplementation((_card, _signal, _isCurrent, owner) =>
      commitShareCardSave({
        fileUri: 'cc68-double-save.png',
        owner,
        save: () => native.promise,
        cleanup: () => Promise.resolve(),
      })
    )
    render(<Harness />)
    await ready()
    await userEvent.click(screen.getByTestId('share-card-save'))
    await waitFor(() => expect(nativeShareCardSavePending()).toBe(true))
    // Save is aria-disabled now; force models the user tapping it again anyway.
    await userEvent.click(screen.getByTestId('share-card-save'), { force: true })
    expect(screen.getByText(i18n.t('shareCard.saving'))).toBeInTheDocument()
    expect(screen.queryByText(i18n.t('shareCard.finishingSave'))).not.toBeInTheDocument()
    expect(screen.queryByTestId('share-card-error')).not.toBeInTheDocument()
    await act(async () => {
      native.resolve()
      await native.promise
    })
    expect(await screen.findByText(i18n.t('shareCard.saved'))).toBeInTheDocument()
    expect(boundary.permission).toHaveBeenCalledOnce()
    expect(boundary.prepare).toHaveBeenCalledTimes(2)
    expect(boundary.save).toHaveBeenCalledOnce()
  })
  it('U-SINGLE-WRITE: two Save activations in one task pass the composer guard once', async () => {
    render(<Harness />)
    await ready()
    const save = screen.getByTestId('share-card-save')
    // Both presses run before React re-renders, so only the save guard can stop the second.
    act(() => {
      save.click()
      save.click()
    })
    expect(await screen.findByText(i18n.t('shareCard.saved'))).toBeInTheDocument()
    expect(boundary.permission).toHaveBeenCalledOnce()
    expect(boundary.prepare).toHaveBeenCalledTimes(2)
    expect(boundary.save).toHaveBeenCalledOnce()
  })
})
