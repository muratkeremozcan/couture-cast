// Learning path Step 38: Community feed by climate band.
// Story 6.1 Task 8 owner: the compose sheet.
// Learning path Step 68: Five-tab navigation and back pattern.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-68-five-tab-navigation-and-back-pattern
// Learning path Step 82: Suggested Community descriptions.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-82-suggested-community-descriptions
// Story CC-7.11 test owner (TEA): 7.11-NAT-032, 7.11-NAT-033, the compose header is the layer's
// swipe handle beside its X. [Codex 7.11 #3]: X and a swipe share one guarded close, so a draft
// with a photo or text asks "Discard this post?" first (Keep editing or Discard).
// Test design: _bmad-output/test-artifacts/test-design-7-11-five-tab-navigation-back-pattern.md.
//
// The network boundary stays REAL and is driven through MSW: the sheet's job is to
// turn a three-step publish (allocate, raw-byte PUT, publish) and its failures into
// rendered states, and a stubbed client would leave the failure half unproven. Only
// the four native modules `src/lib/community.ts` imports lazily are mocked.
import React, { createElement, useState } from 'react'
import { run as runAxe } from 'axe-core'
import type * as ReactNativeModule from 'react-native'
import type * as CommunityModule from '@/src/lib/community'
import type * as EdgeToEdgeTestUtils from '@/src/test-utils/edge-to-edge-modal'
import { delay, http, HttpResponse } from 'msw'
import {
  act,
  configure,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

vi.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en', regionCode: 'US' }],
}))

const imagePicker = vi.hoisted(() => ({
  requestMediaLibraryPermissionsAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
}))
vi.mock('expo-image-picker', () => imagePicker)
// Counts allocation where the sheet calls it, before any network hop.
vi.mock('@/src/lib/community', async (importOriginal) => {
  const actual = await importOriginal<typeof CommunityModule>()
  return {
    ...actual,
    allocateCommunityLookFromMobile: vi.fn(actual.allocateCommunityLookFromMobile),
  }
})

const imageManipulator = vi.hoisted(() => ({ manipulateAsync: vi.fn() }))
vi.mock('expo-image-manipulator', () => ({
  manipulateAsync: imageManipulator.manipulateAsync,
  SaveFormat: { JPEG: 'jpeg' },
}))

vi.mock('expo-file-system', () => ({
  File: class {
    uri: string
    constructor(uri: string) {
      this.uri = uri
    }
    bytes() {
      return Promise.resolve(new Uint8Array([1, 2, 3, 4]))
    }
  },
  Paths: { cache: 'file:///cache/' },
}))

vi.mock('expo-crypto', () => ({
  digest: vi.fn().mockResolvedValue(new Uint8Array(32).buffer),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}))

/**
 * `accessibilityState` is a NATIVE-only prop that react-native-web does not forward,
 * so the confirmation checkbox's checked state cannot be read off the DOM. The
 * recorder renders the REAL `TouchableOpacity`.
 */
const touchableSpy = vi.hoisted(() => ({
  props: new Map<string, Record<string, unknown>>(),
  createElement: null as unknown as typeof createElement,
}))
vi.mock('react-native-safe-area-context', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  const { TEST_SAFE_AREA_INSETS } = await vi.importActual<typeof EdgeToEdgeTestUtils>(
    '@/src/test-utils/edge-to-edge-modal'
  )
  return { ...actual, useSafeAreaInsets: () => TEST_SAFE_AREA_INSETS }
})
const setAccessibilityFocusMock = vi.hoisted(() =>
  vi.fn<typeof ReactNativeModule.AccessibilityInfo.setAccessibilityFocus>()
)
const alertMock = vi.hoisted(() => vi.fn<typeof ReactNativeModule.Alert.alert>())
vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactNativeModule>()
  const { recordModalProps } = await vi.importActual<typeof EdgeToEdgeTestUtils>(
    '@/src/test-utils/edge-to-edge-modal'
  )
  const RealTouchable = actual.TouchableOpacity
  function RecordingTouchable(props: Record<string, unknown>) {
    if (typeof props.testID === 'string') {
      touchableSpy.props.set(props.testID, props)
    }
    return touchableSpy.createElement(RealTouchable as never, props)
  }
  return {
    ...actual,
    Modal: recordModalProps(actual.Modal),
    // `Platform.OS` is redefined per test because the sheet's focus move only
    // runs off web, and react-native-web's own `findNodeHandle` throws
    // unconditionally. Same shape as `wardrobe/capsule-builder-modal.test.tsx`.
    AccessibilityInfo: {
      ...actual.AccessibilityInfo,
      setAccessibilityFocus: setAccessibilityFocusMock,
    },
    findNodeHandle: vi.fn(),
    // react-native-web's Alert draws nothing; the recorded call is the discard prompt.
    Alert: { ...actual.Alert, alert: alertMock },
    Platform: { ...actual.Platform, OS: 'web' },
    TouchableOpacity: RecordingTouchable,
  }
})

touchableSpy.createElement = createElement

import { Platform, findNodeHandle } from 'react-native'
import {
  COMMUNITY_FEED_DISABLED_MESSAGE,
  COMMUNITY_MEDIA_UNAVAILABLE_MESSAGE,
  type EmbeddedCommunityChallenge,
} from '@couture/api-client/contracts/http'
import enUS from '@/assets/locales/en-US.json'
import i18n, { initI18n } from '@/src/lib/i18n'
import {
  CommunityRequestError,
  allocateCommunityLookFromMobile,
} from '@/src/lib/community'
import {
  mobileApplicationUserId,
  setMobileAccessTokenResolver,
  setMobileApplicationUserId,
} from '@/src/lib/mobile-auth'
import { press } from '@/src/test-utils/press'
import { dragFrom } from '@/src/test-utils/layer-swipe'
import { LAYER_SWIPE_CLOSE_PX } from '@/components/edge-to-edge-modal'
import { setViewport } from '@/src/test-utils/viewport'
import { drainMacrotask } from '@/src/test-utils/drain-macrotask'
import { server } from '@/src/test-utils/msw/server'
import {
  CommunityPostSheet,
  communityErrorTranslation,
  useResolvedCommunityLocale,
} from './community-post-sheet'
import {
  EDGE_TO_EDGE_MODAL_PROPS,
  TEST_SAFE_AREA_INSETS,
  lastModalProps,
  paddingBottomOf,
  liveFontMarkerPlacement,
} from '@/src/test-utils/edge-to-edge-modal'

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
const UPLOAD_URL = 'https://mock-upload.test/upload'
const SUGGESTION = 'A layered outfit photographed against a plain wall.'
const SDK_ERROR_MESSAGE = 'Response returned an error code'

const CHALLENGE: EmbeddedCommunityChallenge = {
  id: 'challenge-autumn',
  slug: 'autumn-layers',
  climateBand: 'temperate_dry',
  title: 'Autumn Layers Challenge',
  body: 'Style your favourite transitional layering pieces for temperate weather.',
  startsAt: '2026-08-31T00:00:00.000Z',
  endsAt: '2026-09-07T00:00:00.000Z',
  timeZone: 'Europe/Istanbul',
}

const publishedItem = {
  id: 'post-new-42',
  caption: null,
  altText: SUGGESTION,
  climateBand: 'temperate_dry' as const,
  imageAccess: {
    url: 'https://storage.test/post-new-42.jpg',
    expiresAt: '2030-01-01T00:00:00.000Z',
  },
  publishedAt: null,
  createdAt: '2026-09-05T12:00:00.000Z',
  status: 'pending_review' as const,
  challengeId: null,
  author: { displayName: 'You', isSelf: true },
}

function allocateSession(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      postId: 'post-new-42',
      uploadSessionId: 'session-42',
      uploadUrl: UPLOAD_URL,
      uploadToken: 'token-42',
      requiredHeaders: { 'content-type': 'image/jpeg' },
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      altTextSuggestion: SUGGESTION,
      altTextSuggestionLocale: 'en-US',
      ...overrides,
    },
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const errorEnvelope = (
  status: number,
  message: string,
  headers?: Record<string, string>
) =>
  HttpResponse.json(
    { statusCode: status, message, error: 'Error' },
    { status, ...(headers ? { headers } : {}) }
  )

function renderSheet(
  props: Partial<React.ComponentProps<typeof CommunityPostSheet>> = {}
) {
  const onClose = vi.fn()
  const onPublished = vi.fn()
  const utils = render(
    <CommunityPostSheet visible onClose={onClose} onPublished={onPublished} {...props} />
  )
  return { ...utils, onClose, onPublished }
}

/** A real button outside the sheet, so focus has somewhere to be restored to. */
function SheetHarness() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" data-testid="opener" onClick={() => setOpen(true)}>
        Share
      </button>
      <CommunityPostSheet
        visible={open}
        onClose={() => setOpen(false)}
        onPublished={vi.fn()}
      />
    </>
  )
}

/**
 * Story CC-7.11 D13: the one discard prompt a dirty close raised, with its two choices. Each
 * choice runs the button's own handler, as the native alert does when it is tapped.
 */
function discardPrompt() {
  const alert = alertMock
  expect(alert, 'one discard prompt').toHaveBeenCalledTimes(1)
  const [title, message, buttons = []] = alert.mock.calls[0]!
  expect(title).toBe(enUS.community.compose.discardTitle)
  expect(title).toBe('Discard this post?')
  // Story CC-7.11 D13: the prompt says what a discard loses.
  expect(message).toBe(enUS.community.compose.discardMessage)
  expect(message).toBe('The photo and text in this post will be lost.')
  expect(buttons.map(({ text, style }) => ({ text, style }))).toEqual([
    { text: enUS.community.compose.discardKeep, style: 'cancel' },
    { text: enUS.community.compose.discard, style: 'destructive' },
  ])
  const choose = (index: number) => () =>
    act(() => {
      buttons[index]!.onPress?.()
    })
  return { keepEditing: choose(0), discard: choose(1) }
}

async function pickAndAllocate() {
  press(screen.getByTestId('community-pick-image-button'))
  await screen.findByTestId('community-post-preview-image')
  await waitFor(() =>
    expect(
      screen.getByTestId<HTMLTextAreaElement>('community-alt-text-input').value
    ).toBe(SUGGESTION)
  )
}

describe('CommunityPostSheet (Story 6.1)', () => {
  let restoreAccessTokenResolver: (() => void) | undefined

  beforeAll(async () => {
    const apiBaseUrl =
      typeof window !== 'undefined' ? window.location.origin : 'https://mock-api.test'
    vi.stubEnv('EXPO_PUBLIC_API_BASE_URL', apiBaseUrl)
    process.env.EXPO_PUBLIC_API_BASE_URL = apiBaseUrl
    // The three-step publish is three MSW service-worker round trips, which can
    // outrun the 1000ms default on a loaded runner.
    configure({ asyncUtilTimeout: 5_000 })
    await initI18n()
    await i18n.changeLanguage('en-US')
  })

  afterAll(() => {
    vi.unstubAllEnvs()
  })

  beforeEach(() => {
    touchableSpy.props.clear()
    restoreAccessTokenResolver = setMobileAccessTokenResolver(() => 'session-token')
    imagePicker.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    imagePicker.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///community-photo.jpg', width: 1200, height: 1200 }],
    })
    imageManipulator.manipulateAsync.mockResolvedValue({
      uri: 'file:///prepared.jpg',
      width: 1200,
      height: 1200,
    })
    server.use(
      http.post('*/api/v1/community/posts/allocate', () =>
        HttpResponse.json(allocateSession())
      ),
      http.put(UPLOAD_URL, () => new HttpResponse(null, { status: 200 })),
      http.post('*/api/v1/community/posts/publish', () =>
        HttpResponse.json({ data: publishedItem })
      )
    )
  })

  afterEach(async () => {
    restoreAccessTokenResolver?.()
    restoreAccessTokenResolver = undefined
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true })
    await i18n.changeLanguage('en-US')
  })

  it('adds the photo suggestion to the editable description and publishes the edited version', async () => {
    const describe = vi.fn()
    const publish = vi.fn()
    server.use(
      http.post('*/api/v1/community/posts/describe', async ({ request }) => {
        describe(await request.json())
        return HttpResponse.json({ data: { caption: 'This photo features blue tones.' } })
      }),
      http.post('*/api/v1/community/posts/publish', async ({ request }) => {
        publish(await request.json())
        return HttpResponse.json({ data: publishedItem })
      })
    )
    const { onPublished } = renderSheet()
    expect(screen.queryByTestId('community-suggest-description')).toBeNull()
    await pickAndAllocate()
    const caption = screen.getByTestId('community-caption-input')
    expect(caption).toHaveValue('')
    expect(describe).not.toHaveBeenCalled()
    const suggestion = screen.getByTestId('community-suggest-description')
    expect(screen.getAllByRole('button', { name: 'Suggest a description' })).toEqual([
      suggestion,
    ])
    press(suggestion)
    await waitFor(() => expect(caption).toHaveValue('This photo features blue tones.'))
    expect(describe).toHaveBeenCalledExactlyOnceWith({
      postId: 'post-new-42',
      uploadSessionId: 'session-42',
    })
    expect(screen.getByTestId('community-description-suggested')).toHaveTextContent(
      'Suggested'
    )
    const editedCaption = 'Blue tones are my favorite.'
    fireEvent.change(caption, { target: { value: editedCaption } })
    expect(caption).toHaveValue(editedCaption)
    expect(screen.queryByTestId('community-description-suggested')).toBeNull()
    expect(screen.queryByTestId('community-suggest-description')).toBeNull()
    press(screen.getByTestId('community-confirm-alt-text'))
    press(screen.getByTestId('community-publish-button'))
    await waitFor(() => expect(onPublished).toHaveBeenCalledOnce())
    expect(publish).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ caption: editedCaption })
    )
  })

  it('ignores the earlier photo reply and can suggest text for the replacement upload', async () => {
    const firstRequest = vi.fn()
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const release = deferred<void>()
    const secondAltText = 'An outfit photographed beside a window.'
    server.use(
      http.post(
        '*/api/v1/community/posts/describe',
        async () => {
          firstRequest()
          await release.promise
          return HttpResponse.json({
            data: { caption: 'The first photo has blue tones.' },
          })
        },
        { once: true }
      ),
      http.post('*/api/v1/community/posts/describe', () =>
        HttpResponse.json({ data: { caption: 'The second photo has gold tones.' } })
      )
    )
    renderSheet()
    await pickAndAllocate()
    press(screen.getByTestId('community-suggest-description'))
    try {
      await waitFor(() => expect(firstRequest).toHaveBeenCalledOnce())
      // The MSW worker reconstructs its Request and cannot see the caller's abort signal.
      const signal = fetchSpy.mock.calls.find(
        ([url]) =>
          typeof url === 'string' && url.endsWith('/api/v1/community/posts/describe')
      )?.[1]?.signal
      expect(signal?.aborted).toBe(false)
      imagePicker.launchImageLibraryAsync.mockResolvedValueOnce({
        canceled: false,
        assets: [{ uri: 'file:///replacement.jpg', width: 1200, height: 1200 }],
      })
      server.use(
        http.post('*/api/v1/community/posts/allocate', () =>
          HttpResponse.json(
            allocateSession({
              postId: 'post-new-43',
              uploadSessionId: 'session-43',
              altTextSuggestion: secondAltText,
            })
          )
        )
      )
      press(screen.getByTestId('community-change-image-button'))
      await waitFor(() =>
        expect(screen.getByTestId('community-alt-text-input')).toHaveValue(secondAltText)
      )
      await waitFor(() => expect(signal?.aborted).toBe(true))
    } finally {
      await act(async () => {
        release.resolve()
        await release.promise
      })
    }
    const caption = screen.getByTestId('community-caption-input')
    expect(caption).toHaveValue('')
    expect(screen.queryByTestId('community-description-suggested')).toBeNull()
    press(screen.getByTestId('community-suggest-description'))
    await waitFor(() => expect(caption).toHaveValue('The second photo has gold tones.'))
    expect(screen.getByTestId('community-description-suggested')).toHaveTextContent(
      'Suggested'
    )
    press(screen.getByTestId('community-accept-description'))
    expect(screen.queryByTestId('community-description-suggested')).toBeNull()
    expect(caption).toHaveValue('The second photo has gold tones.')
  })

  it.each([200, 403])(
    'keeps a previous member response with status %i out of the sheet',
    async (status) => {
      const started = vi.fn()
      const release = deferred<void>()
      const previousMember = mobileApplicationUserId()
      const response =
        status === 200
          ? HttpResponse.json({ data: { caption: 'The earlier member has blue tones.' } })
          : errorEnvelope(status, 'The previous session ended.')
      server.use(
        http.post('*/api/v1/community/posts/describe', async () => {
          started()
          await release.promise
          return response
        })
      )
      setMobileApplicationUserId('first-member')
      try {
        renderSheet()
        await pickAndAllocate()
        const suggest = screen.getByTestId('community-suggest-description')
        press(suggest)
        await waitFor(() => expect(started).toHaveBeenCalledOnce())
        expect(suggest).toHaveAttribute('aria-disabled', 'true')
        act(() => setMobileApplicationUserId('second-member'))
        release.resolve()
        expect(
          await screen.findByRole('button', {
            name: 'Suggest a description',
          })
        ).not.toHaveAttribute('aria-disabled', 'true')
        expect(screen.getByTestId('community-caption-input')).toHaveValue('')
        expect(screen.queryByTestId('community-description-suggested')).toBeNull()
        expect(screen.queryByText(/could not suggest a description/i)).toBeNull()
      } finally {
        release.resolve()
        act(() => setMobileApplicationUserId(previousMember))
      }
    }
  )

  it('allows a manual publication after refusing malformed suggested text', async () => {
    const publish = vi.fn()
    server.use(
      http.post('*/api/v1/community/posts/describe', () =>
        HttpResponse.json({ data: { caption: 'See https://example.test/look.' } })
      ),
      http.post('*/api/v1/community/posts/publish', async ({ request }) => {
        publish(await request.json())
        return HttpResponse.json({ data: publishedItem })
      })
    )
    const { onPublished } = renderSheet()
    await pickAndAllocate()
    press(screen.getByTestId('community-suggest-description'))
    expect(await screen.findByText(/could not suggest a description/i)).toBeVisible()
    const caption = screen.getByTestId('community-caption-input')
    expect(caption).toHaveValue('')
    expect(screen.queryByTestId('community-description-suggested')).toBeNull()
    const manual = 'My own description.'
    fireEvent.change(caption, { target: { value: manual } })
    press(screen.getByTestId('community-confirm-alt-text'))
    press(screen.getByTestId('community-publish-button'))
    await waitFor(() => expect(onPublished).toHaveBeenCalledOnce())
    expect(publish).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ caption: manual })
    )
  })

  it.each(['community-caption-input', 'community-title-input'])(
    'discards a pending suggestion after an edit is cleared in %s',
    async (fieldId) => {
      const started = vi.fn()
      const finished = deferred<void>()
      const fetchSpy = vi.spyOn(globalThis, 'fetch')
      server.use(
        http.post('*/api/v1/community/posts/describe', async () => {
          started()
          await finished.promise
          return HttpResponse.json({
            data: { caption: 'The late photo has blue tones.' },
          })
        })
      )
      renderSheet()
      await pickAndAllocate()
      press(screen.getByTestId('community-suggest-description'))
      try {
        await waitFor(() => expect(started).toHaveBeenCalledOnce())
        const signal = fetchSpy.mock.calls.find(
          ([url]) =>
            typeof url === 'string' && url.endsWith('/api/v1/community/posts/describe')
        )?.[1]?.signal
        expect(signal?.aborted).toBe(false)
        const field = screen.getByTestId(fieldId)
        fireEvent.change(field, { target: { value: 'A quick draft' } })
        fireEvent.change(field, { target: { value: '' } })
        expect(signal?.aborted).toBe(true)
      } finally {
        finished.resolve()
      }
      expect(screen.getByTestId('community-caption-input')).toHaveValue('')
      expect(screen.queryByTestId('community-description-suggested')).toBeNull()
      expect(
        screen.getByRole('button', { name: 'Suggest a description' })
      ).not.toHaveAttribute('aria-disabled', 'true')
    }
  )

  it('clears an unaccepted suggestion on photo change and preserves accepted text', async () => {
    const altTexts = [
      SUGGESTION,
      'A photo by the window.',
      'A photo against a blue wall.',
    ]
    let upload = 0
    const suggestion = 'This photo features blue tones.'
    server.use(
      http.post('*/api/v1/community/posts/allocate', () =>
        HttpResponse.json(allocateSession({ altTextSuggestion: altTexts[upload++] }))
      ),
      http.post('*/api/v1/community/posts/describe', () =>
        HttpResponse.json({ data: { caption: suggestion } })
      )
    )
    renderSheet()
    await pickAndAllocate()
    press(screen.getByTestId('community-suggest-description'))
    await screen.findByTestId('community-description-suggested')
    const caption = screen.getByTestId('community-caption-input')
    expect(caption).toHaveValue(suggestion)

    imagePicker.launchImageLibraryAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///second-photo.jpg', width: 1200, height: 1200 }],
    })
    press(screen.getByTestId('community-change-image-button'))
    await screen.findByDisplayValue(altTexts[1]!)
    expect(caption).toHaveValue('')
    expect(screen.queryByTestId('community-description-suggested')).toBeNull()
    press(screen.getByTestId('community-suggest-description'))
    await screen.findByTestId('community-description-suggested')
    press(screen.getByTestId('community-accept-description'))
    expect(screen.queryByTestId('community-description-suggested')).toBeNull()

    imagePicker.launchImageLibraryAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///third-photo.jpg', width: 1200, height: 1200 }],
    })
    press(screen.getByTestId('community-change-image-button'))
    await screen.findByDisplayValue(altTexts[2]!)
    expect(caption).toHaveValue(suggestion)
    expect(screen.queryByTestId('community-description-suggested')).toBeNull()
    expect(upload).toBe(3)
  })

  it('returns to manual entry at five seconds while the bearer read is stalled', async () => {
    const describe = vi.fn()
    server.use(
      http.post('*/api/v1/community/posts/describe', () => {
        describe()
        return HttpResponse.json({ data: { caption: 'A belated description.' } })
      })
    )
    renderSheet()
    await pickAndAllocate()
    const token = deferred<string>()
    const readToken = vi.fn(() => token.promise)
    const restore = setMobileAccessTokenResolver(readToken)
    const suggest = screen.getByTestId('community-suggest-description')
    vi.useFakeTimers()
    try {
      press(suggest)
      await act(async () => await vi.advanceTimersByTimeAsync(4_999))
      expect(readToken).toHaveBeenCalledOnce()
      expect(suggest).toHaveAttribute('aria-disabled', 'true')
      await act(async () => await vi.advanceTimersByTimeAsync(1))
      expect(screen.getByText(/could not suggest a description/i)).toBeVisible()
    } finally {
      vi.useRealTimers()
      restore()
      await act(async () => {
        token.resolve('session-token')
        await token.promise
        await drainMacrotask()
      })
    }
    expect(describe).not.toHaveBeenCalled()
    const caption = screen.getByTestId('community-caption-input')
    expect(caption).toHaveValue('')
    fireEvent.change(caption, { target: { value: 'My manual description.' } })
    expect(caption).toHaveValue('My manual description.')
  })

  it.each(['verified', 'hidden', 'close', 'identity'] as const)(
    'retains a deferred PHPicker selection during foreground suspension and resumes only for %s',
    async (outcome) => {
      Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true })
      let choose!: (value: {
        canceled: boolean
        assets: { uri: string; width: number; height: number }[]
      }) => void
      const picked = new Promise<{
        canceled: boolean
        assets: { uri: string; width: number; height: number }[]
      }>((resolve) => {
        choose = resolve
      })
      imagePicker.launchImageLibraryAsync.mockReturnValueOnce(picked)
      let allocations = 0
      server.use(
        http.post('*/api/v1/community/posts/allocate', () => {
          allocations++
          return HttpResponse.json(allocateSession())
        })
      )
      const callbacks = { onClose: vi.fn(), onPublished: vi.fn() }
      const view = render(<CommunityPostSheet visible {...callbacks} />)
      press(screen.getByTestId('community-pick-image-button'))
      await waitFor(() => expect(imagePicker.launchImageLibraryAsync).toHaveBeenCalled())
      view.rerender(<CommunityPostSheet visible suspended {...callbacks} />)
      await act(async () => {
        choose({
          canceled: false,
          assets: [{ uri: 'file:///explicit-selection.jpg', width: 1200, height: 1200 }],
        })
        await picked
      })
      expect(
        await screen.findByTestId('community-post-preview-image')
      ).toBeInTheDocument()
      expect(allocations).toBe(0)
      if (outcome === 'verified') {
        view.rerender(<CommunityPostSheet visible suspended={false} {...callbacks} />)
        await waitFor(() => expect(allocations).toBe(1))
        expect(allocateCommunityLookFromMobile).toHaveBeenCalledOnce()
        await waitFor(() =>
          expect(
            screen.getByTestId<HTMLTextAreaElement>('community-alt-text-input').value
          ).toBe(SUGGESTION)
        )
      } else {
        if (outcome === 'close') {
          // The picked photo makes the draft dirty, so X asks first (Story CC-7.11 D13).
          press(screen.getByTestId('community-post-sheet-close'))
          expect(callbacks.onClose).not.toHaveBeenCalled()
          discardPrompt().discard()
          expect(callbacks.onClose).toHaveBeenCalledTimes(1)
        } else if (outcome === 'identity')
          view.rerender(<CommunityPostSheet key="new-owner" visible {...callbacks} />)
        else view.rerender(<CommunityPostSheet visible={false} {...callbacks} />)
        view.rerender(
          <CommunityPostSheet
            key={outcome === 'identity' ? 'new-owner' : undefined}
            visible
            {...callbacks}
          />
        )
        // Cancelling the suspended wait and any resume both run as microtasks, so one
        // macrotask is enough for a regression to reach the allocate call.
        await act(async () => {
          await drainMacrotask()
        })
        expect(allocateCommunityLookFromMobile).not.toHaveBeenCalled()
        expect(allocations).toBe(0)
        expect(
          screen.queryByTestId('community-post-preview-image')
        ).not.toBeInTheDocument()
      }
    }
  )
  it('6.1-MOB-075 moves accessibility focus into the sheet on a native surface', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true })
    vi.mocked(findNodeHandle).mockReturnValue(73)

    renderSheet()

    // Focus containment starts by moving the reader in; react-native-web's own
    // trap does this on web, so the explicit move is native-only.
    await waitFor(() => expect(setAccessibilityFocusMock).toHaveBeenCalledWith(73))
  })

  it('6.1-MOB-076 says why an allocate was refused instead of leaking the SDK wording', async () => {
    server.use(
      http.post('*/api/v1/community/posts/allocate', () =>
        errorEnvelope(503, COMMUNITY_FEED_DISABLED_MESSAGE)
      )
    )
    renderSheet()

    press(screen.getByTestId('community-pick-image-button'))

    expect((await screen.findByTestId('community-publish-error')).textContent).toBe(
      enUS.community.error.disabled
    )
    expect(document.body.textContent).not.toContain(SDK_ERROR_MESSAGE)
  })

  it('6.1-MOB-077 abandons an in-flight upload quietly when the sheet is closed', async () => {
    server.use(
      http.post('*/api/v1/community/posts/allocate', async () => {
        await delay(250)
        return HttpResponse.json(allocateSession())
      })
    )
    const { onClose } = renderSheet()

    press(screen.getByTestId('community-pick-image-button'))
    // The busy status shows while the picker is still open, before the photo is in the draft;
    // the case starts once the photo is in and its allocate is on the wire.
    await screen.findByTestId('community-post-preview-image')
    await waitFor(() => expect(allocateCommunityLookFromMobile).toHaveBeenCalledOnce())
    expect(screen.getByTestId('community-publish-status')).toBeInTheDocument()

    // Story CC-7.11 D13: the photo makes the draft dirty, so X asks before it drops it. The
    // busy guard holds only a publish, so X stays live while the photo uploads.
    const close = screen.getByTestId('community-post-sheet-close')
    expect(close).not.toHaveAttribute('aria-disabled', 'true')
    press(close)
    expect(onClose).not.toHaveBeenCalled()
    discardPrompt().discard()
    expect(onClose).toHaveBeenCalledTimes(1)

    // The abandoned request must not come back to complain, or to fill in a
    // suggestion for a sheet the author already left.
    await delay(400)
    expect(screen.queryByTestId('community-publish-error')).toBeNull()
    expect(
      screen.getByTestId<HTMLTextAreaElement>('community-alt-text-input').value
    ).toBe('')
  })

  // Story CC-7.11 D13: the compose sheet keeps its X, and its header is the swipe handle.
  it('[7.11-NAT-032] [7.11-NAT-033] a swipe down on the header closes like the X; a short one does not', async () => {
    const { onClose } = renderSheet()
    const handle = screen.getByTestId('layer-swipe-handle')
    expect(handle.contains(screen.getByTestId('community-post-sheet-close'))).toBe(true)

    await dragFrom(handle, { dy: LAYER_SWIPE_CLOSE_PX / 2 })
    expect(onClose).not.toHaveBeenCalled()

    await dragFrom(handle, { dy: LAYER_SWIPE_CLOSE_PX + 40 })
    expect(onClose).toHaveBeenCalledTimes(1)
    // An empty draft has nothing to lose, so it closes at once.
    expect(alertMock).not.toHaveBeenCalled()
  })

  it('[Codex 7.11 #3] [7.11-NAT-032] a swipe on a dirty draft asks first; Keep editing keeps the sheet and the draft', async () => {
    const { onClose } = renderSheet()
    const caption = screen.getByTestId('community-caption-input')
    fireEvent.change(caption, { target: { value: 'Layers for the wind.' } })

    await dragFrom(screen.getByTestId('layer-swipe-handle'), {
      dy: LAYER_SWIPE_CLOSE_PX + 40,
    })
    const prompt = discardPrompt()
    expect(onClose).not.toHaveBeenCalled()

    prompt.keepEditing()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByTestId('community-post-sheet')).toBeInTheDocument()
    expect(screen.getByTestId('community-caption-input')).toHaveValue(
      'Layers for the wind.'
    )
  })

  it('[Codex 7.11 #3] [7.11-NAT-032] a swipe on a dirty draft closes the sheet once the member picks Discard', async () => {
    const { onClose } = renderSheet()
    await pickAndAllocate()

    await dragFrom(screen.getByTestId('layer-swipe-handle'), {
      dy: LAYER_SWIPE_CLOSE_PX + 40,
    })
    const prompt = discardPrompt()
    expect(onClose).not.toHaveBeenCalled()

    prompt.discard()
    expect(onClose).toHaveBeenCalledTimes(1)
    // Discard drops the draft: the sheet the parent keeps mounted starts empty.
    expect(screen.queryByTestId('community-post-preview-image')).toBeNull()
    expect(
      screen.getByTestId<HTMLTextAreaElement>('community-alt-text-input').value
    ).toBe('')
  })

  it('6.1-MOB-078 keeps the sheet open while a post publishes, then the publish lands', async () => {
    server.use(
      http.post('*/api/v1/community/posts/publish', async () => {
        await delay(250)
        return HttpResponse.json({ data: publishedItem })
      })
    )
    const { onClose, onPublished } = renderSheet()

    await pickAndAllocate()
    press(screen.getByTestId('community-confirm-alt-text'))
    await waitFor(() =>
      expect(
        screen.getByTestId('community-publish-button').getAttribute('aria-disabled')
      ).not.toBe('true')
    )
    press(screen.getByTestId('community-publish-button'))
    await screen.findByTestId('community-publish-status')

    // Story CC-7.11 D13 busy guard (replaces "X abandons the publish"): X is disabled while
    // publishing, and neither X nor a swipe closes or prompts.
    const close = screen.getByTestId('community-post-sheet-close')
    expect(close.getAttribute('aria-disabled')).toBe('true')
    press(close)
    await dragFrom(screen.getByTestId('layer-swipe-handle'), {
      dy: LAYER_SWIPE_CLOSE_PX + 40,
    })
    expect(onClose).not.toHaveBeenCalled()
    expect(alertMock).not.toHaveBeenCalled()

    await waitFor(() => expect(onPublished).toHaveBeenCalledTimes(1))
    expect(screen.queryByTestId('community-publish-error')).toBeNull()
  })

  it('6.1-MOB-060 announces itself as a modal dialog, contains focus and gives it back', async () => {
    render(<SheetHarness />)

    const opener = screen.getByTestId('opener')
    opener.focus()
    fireEvent.click(opener)

    const sheet = await screen.findByTestId('community-post-sheet')
    expect(sheet.getAttribute('aria-modal')).toBe('true')
    await waitFor(() => expect(sheet.getAttribute('role')).toBe('dialog'))
    await waitFor(() => expect(sheet.contains(document.activeElement)).toBe(true))

    press(screen.getByTestId('community-post-sheet-close'))

    await waitFor(() => expect(screen.queryByTestId('community-post-sheet')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(opener))
  })

  it('6.1-MOB-061 keeps publish dead until a confirmed description exists, and says why', async () => {
    renderSheet()

    const publish = screen.getByTestId('community-publish-button')
    expect(publish.getAttribute('aria-disabled')).toBe('true')
    /*
     * The reason the control is dead is spoken, never implied by dimming alone,
     * and it names the ACTUAL blocker. With no photo chosen yet that is the photo,
     * not the alt-text confirmation the hint used to recite whatever was wrong.
     */
    expect(touchableSpy.props.get('community-publish-button')).toMatchObject({
      accessibilityHint: enUS.community.validation.photoRequired,
    })
    expect(screen.getByTestId('community-pick-image-button')).toBeInTheDocument()

    await pickAndAllocate()
    expect(
      screen.getByTestId('community-publish-button').getAttribute('aria-disabled')
    ).toBe('true')
    expect(touchableSpy.props.get('community-publish-button')?.accessibilityHint).toBe(
      enUS.community.validation.altConfirmRequired
    )
    // Story CC-7.10: the checkbox state is the aria prop now, so it is read from the DOM.
    expect(touchableSpy.props.get('community-confirm-alt-text')).toMatchObject({
      accessibilityRole: 'checkbox',
    })
    expect(screen.getByTestId('community-confirm-alt-text')).toHaveAttribute(
      'aria-checked',
      'false'
    )

    press(screen.getByTestId('community-confirm-alt-text'))

    await waitFor(() =>
      expect(
        screen.getByTestId('community-publish-button').getAttribute('aria-disabled')
      ).not.toBe('true')
    )
    expect(screen.getByTestId('community-confirm-alt-text')).toHaveAttribute(
      'aria-checked',
      'true'
    )
    expect(touchableSpy.props.get('community-publish-button')?.accessibilityHint).toBe(
      undefined
    )

    // An emptied description closes the gate again.
    fireEvent.change(screen.getByTestId('community-alt-text-input'), {
      target: { value: '   ' },
    })
    await waitFor(() =>
      expect(
        screen.getByTestId('community-publish-button').getAttribute('aria-disabled')
      ).toBe('true')
    )
  })

  it('6.1-MOB-062 validates the caption against the contract and counts its characters', async () => {
    renderSheet()

    const caption = screen.getByTestId('community-caption-input')
    fireEvent.change(caption, { target: { value: 'Shop it at www.example.com' } })
    expect((await screen.findByTestId('community-caption-error')).textContent).toBe(
      enUS.community.validation.captionUrl
    )

    fireEvent.change(caption, { target: { value: 'Write to me@example.xyz' } })
    await waitFor(() =>
      expect(screen.getByTestId('community-caption-error').textContent).toBe(
        enUS.community.validation.captionEmail
      )
    )

    fireEvent.change(caption, { target: { value: 'a'.repeat(281) } })
    await waitFor(() =>
      expect(screen.getByTestId('community-caption-error').textContent).toBe(
        enUS.community.validation.captionTooLong
      )
    )
    expect(screen.getByTestId('community-caption-count').textContent).toBe(
      '281 of 280 characters'
    )

    fireEvent.change(caption, { target: { value: 'Merino under a waxed shell' } })
    await waitFor(() =>
      expect(screen.queryByTestId('community-caption-error')).toBeNull()
    )
  })

  it('6.1-MOB-063 leaves the sheet untouched when the picker is cancelled', async () => {
    imagePicker.launchImageLibraryAsync.mockResolvedValue({
      canceled: true,
      assets: null,
    })
    let allocateCalls = 0
    server.use(
      http.post('*/api/v1/community/posts/allocate', () => {
        allocateCalls += 1
        return HttpResponse.json(allocateSession())
      })
    )
    renderSheet()

    press(screen.getByTestId('community-pick-image-button'))

    await waitFor(() =>
      expect(imagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1)
    )
    await waitFor(() =>
      expect(screen.queryByTestId('community-publish-status')).toBeNull()
    )
    expect(allocateCalls).toBe(0)
    expect(screen.queryByTestId('community-post-preview-image')).toBeNull()
    expect(screen.queryByTestId('community-publish-error')).toBeNull()
  })

  it('6.1-MOB-064 renders the translated copy when photo permission is denied', async () => {
    imagePicker.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: false })
    renderSheet()

    press(screen.getByTestId('community-pick-image-button'))

    const error = await screen.findByTestId('community-publish-error')
    expect(error.textContent).toBe(enUS.community.validation.permissionDenied)
    expect(error.getAttribute('role')).toBe('alert')
  })

  it('6.1-MOB-065 refuses an image below the minimum edge before it allocates anything', async () => {
    imagePicker.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///tiny.jpg', width: 200, height: 900 }],
    })
    let allocateCalls = 0
    server.use(
      http.post('*/api/v1/community/posts/allocate', () => {
        allocateCalls += 1
        return HttpResponse.json(allocateSession())
      })
    )
    renderSheet()

    press(screen.getByTestId('community-pick-image-button'))

    expect((await screen.findByTestId('community-publish-error')).textContent).toBe(
      enUS.community.validation.imageTooSmall
    )
    expect(imageManipulator.manipulateAsync).not.toHaveBeenCalled()
    expect(allocateCalls).toBe(0)
  })

  it('6.1-MOB-066 narrates uploading, then screening and publishing', async () => {
    server.use(
      http.post('*/api/v1/community/posts/allocate', async () => {
        await delay(150)
        return HttpResponse.json(allocateSession())
      }),
      http.post('*/api/v1/community/posts/publish', async () => {
        await delay(150)
        return HttpResponse.json({ data: publishedItem })
      })
    )
    const { onPublished } = renderSheet()
    const publishBusy = () =>
      screen.getByTestId('community-publish-button').getAttribute('aria-busy')
    expect(publishBusy()).toBe('false')

    press(screen.getByTestId('community-pick-image-button'))
    expect((await screen.findByTestId('community-publish-status')).textContent).toContain(
      enUS.community.compose.uploading
    )
    // react-native-web 0.21 renders `aria-busy`, never `accessibilityState.busy`.
    expect(publishBusy()).toBe('true')

    await waitFor(() =>
      expect(
        screen.getByTestId<HTMLTextAreaElement>('community-alt-text-input').value
      ).toBe(SUGGESTION)
    )
    press(screen.getByTestId('community-confirm-alt-text'))
    await waitFor(() =>
      expect(
        screen.getByTestId('community-publish-button').getAttribute('aria-disabled')
      ).not.toBe('true')
    )
    press(screen.getByTestId('community-publish-button'))

    expect((await screen.findByTestId('community-publish-status')).textContent).toContain(
      enUS.community.compose.publishing
    )
    expect(publishBusy()).toBe('true')
    await waitFor(() => expect(onPublished).toHaveBeenCalledTimes(1))
    expect(onPublished).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'post-new-42' })
    )
  })

  it('6.1-MOB-067 maps a publish 429 onto the rate-limit copy, never the SDK wording', async () => {
    server.use(
      http.post('*/api/v1/community/posts/publish', () =>
        errorEnvelope(429, 'Daily post limit reached.')
      )
    )
    const { onPublished } = renderSheet()

    await pickAndAllocate()
    press(screen.getByTestId('community-confirm-alt-text'))
    await waitFor(() =>
      expect(
        screen.getByTestId('community-publish-button').getAttribute('aria-disabled')
      ).not.toBe('true')
    )
    press(screen.getByTestId('community-publish-button'))

    expect((await screen.findByTestId('community-publish-error')).textContent).toBe(
      enUS.community.error.rateLimited
    )
    expect(document.body.textContent).not.toContain(SDK_ERROR_MESSAGE)
    expect(onPublished).not.toHaveBeenCalled()
  })

  it('6.1-MOB-095 tells a publish outage apart from the community kill switch', async () => {
    server.use(
      http.post('*/api/v1/community/posts/publish', () =>
        errorEnvelope(503, COMMUNITY_MEDIA_UNAVAILABLE_MESSAGE)
      )
    )
    renderSheet()

    await pickAndAllocate()
    press(screen.getByTestId('community-confirm-alt-text'))
    await waitFor(() =>
      expect(
        screen.getByTestId('community-publish-button').getAttribute('aria-disabled')
      ).not.toBe('true')
    )
    press(screen.getByTestId('community-publish-button'))

    // `publishPost` answers 503 when the object it just checked can no longer be
    // signed, and the rollout kill switch answers 503 too, so message is the only
    // thing that separates them. Both used to collapse into the generic publish
    // failure, which told the author nothing about waiting.
    expect((await screen.findByTestId('community-publish-error')).textContent).toBe(
      enUS.community.error.mediaUnavailable
    )
    expect(screen.getByTestId('community-publish-error').textContent).not.toBe(
      enUS.community.error.disabled
    )
    expect(document.body.textContent).not.toContain(SDK_ERROR_MESSAGE)
  })

  it('6.1-MOB-068 opts into the weekly challenge, and can opt back out', async () => {
    let publishBody: unknown = null
    server.use(
      http.post('*/api/v1/community/posts/publish', async ({ request }) => {
        publishBody = await request.json()
        return HttpResponse.json({ data: publishedItem })
      })
    )
    renderSheet({ challenge: CHALLENGE, defaultChallengeOptIn: true })

    const toggle = screen.getByTestId('community-post-challenge-toggle')
    expect(toggle.textContent).toContain(CHALLENGE.title)
    press(toggle)
    expect(screen.getByTestId('community-post-challenge-toggle').textContent).toContain(
      enUS.community.compose.challengeNone
    )
    press(screen.getByTestId('community-post-challenge-toggle'))

    await pickAndAllocate()
    press(screen.getByTestId('community-confirm-alt-text'))
    await waitFor(() =>
      expect(
        screen.getByTestId('community-publish-button').getAttribute('aria-disabled')
      ).not.toBe('true')
    )
    press(screen.getByTestId('community-publish-button'))

    await waitFor(() => expect(publishBody).toBeTruthy())
    expect(publishBody).toMatchObject({ challengeId: CHALLENGE.id })
  })

  it('6.1-MOB-069 maps every failure reason onto a catalogue key, never onto a message', () => {
    const cases: [string, string][] = [
      ['signed_out', 'community.error.signedOut'],
      ['age_gate', 'community.error.ageGate'],
      ['not_found', 'community.error.notFound'],
      ['reason_changed', 'community.error.reasonChanged'],
      ['self_report', 'community.error.selfReport'],
      ['disabled', 'community.error.disabled'],
      ['media_unavailable', 'community.error.mediaUnavailable'],
      ['upload_failed', 'community.error.upload'],
      ['permission_denied', 'community.validation.permissionDenied'],
      ['picker_failed', 'community.validation.pickerFailed'],
      ['image_too_small', 'community.validation.imageTooSmall'],
    ]
    for (const [reason, key] of cases) {
      expect(
        communityErrorTranslation(
          new CommunityRequestError(
            reason as ConstructorParameters<typeof CommunityRequestError>[0],
            'Response returned an error code'
          ),
          'community.error.publish',
          'en-US'
        )
      ).toEqual({ key })
      expect(i18n.t(key)).not.toBe(key)
    }

    expect(
      communityErrorTranslation(new Error('anything'), 'community.error.publish', 'en-US')
    ).toEqual({ key: 'community.error.publish' })
    expect(
      communityErrorTranslation(
        new CommunityRequestError('rate_limited', 'slow down'),
        'community.error.publish',
        'en-US'
      )
    ).toEqual({ key: 'community.error.rateLimited' })

    const withTime = communityErrorTranslation(
      new CommunityRequestError('rate_limited', 'slow down', 900),
      'community.error.publish',
      'en-US'
    )
    expect(withTime.key).toBe('community.error.rateLimitedUntil')
    expect(withTime.options?.time).toMatch(/\d{1,2}:\d{2}/)
  })

  it('6.1-MOB-070 narrows the live language to a locale the screener accepts', () => {
    expect(renderHook(() => useResolvedCommunityLocale('fr-FR')).result.current).toBe(
      'fr-FR'
    )
    // An unsupported tag must not be sent to a multilingual screener as-is.
    expect(renderHook(() => useResolvedCommunityLocale('xx-YY')).result.current).toBe(
      'en-US'
    )
  })

  it('6.1-MOB-071 has no axe violations', async () => {
    renderSheet({ challenge: CHALLENGE })
    const sheet = screen.getByTestId('community-post-sheet')
    // react-native-web promotes `role="dialog"` only once the open animation ends,
    // so scanning earlier reports RNW's transient markup rather than this sheet's.
    await waitFor(() => expect(sheet.getAttribute('role')).toBe('dialog'))

    const results = await runAxe(document.body, {
      runOnly: { type: 'tag', values: AXE_TAGS },
    })

    expect(
      results.violations.map((violation) => violation.id),
      JSON.stringify(results.violations, null, 2)
    ).toEqual([])

    /*
     * The regression this guards, same shape as the report modal's radios: React
     * Native's `accessibilityState` object never reaches the web DOM, so both
     * `role="checkbox"` rows rendered with no `aria-checked` and axe failed
     * `aria-required-attr` under WCAG 4.1.2. Asserting the attribute directly means
     * dropping the `aria-checked` prop fails here by name.
     */
    expect(
      Array.from(document.querySelectorAll('[role="checkbox"]'), (node) =>
        node.getAttribute('aria-checked')
      )
    ).toEqual(['false', 'false'])
  })
})

describe('R52 CommunityPostSheet over the system bars', () => {
  // Story 6.15 review P3-1: iOS hides every view outside the accessibility modal view from the
  // XCUITest hierarchy, so the modal's live-font marker must sit inside it.
  it('puts the live-font marker inside the sheet that is the accessibility modal', () => {
    renderSheet()
    expect(liveFontMarkerPlacement().markerInside).toBe(true)
  })

  it('covers the status and navigation bars and keeps the sheet above the gesture bar', () => {
    renderSheet()
    expect(lastModalProps()).toMatchObject({
      ...EDGE_TO_EDGE_MODAL_PROPS,
      transparent: true,
      visible: true,
    })
    expect(paddingBottomOf(screen.getByTestId('community-post-sheet-content'))).toBe(
      24 + TEST_SAFE_AREA_INSETS.bottom
    )
  })

  it('R57 lifts its fields with the wrapper keyboard view under a scrim of its own layer', () => {
    renderSheet()
    const keyboardView = screen.getByTestId('edge-to-edge-modal-keyboard-view')
    expect(keyboardView.contains(screen.getByTestId('community-caption-input'))).toBe(
      true
    )
    // The wrapper paints the scrim; no layer inside the keyboard view adds a second one.
    for (
      let node = screen.getByTestId('community-caption-input').parentElement;
      node && node !== keyboardView;
      node = node.parentElement
    )
      expect(getComputedStyle(node).backgroundColor).not.toMatch(
        /^rgba\(0, 0, 0, 0\.[1-9]/
      )
  })
})

describe('R16 CommunityPostSheet keeps the focused field in view', () => {
  afterEach(async () => {
    await setViewport(414, 896)
  })

  it('6.7b-MOB-075 a frame shrunk by the keyboard scrolls the focused caption and its counter into view', async () => {
    // A short window stands in for the keyboard view's shrink: the sheet's scroll
    // frame is too short for the caption, which starts below it.
    await setViewport(414, 420)
    renderSheet()
    const caption = screen.getByTestId('community-caption-input')
    await waitFor(() =>
      expect(screen.getByTestId('community-post-sheet-content')).toBeVisible()
    )
    expect(screen.queryByTestId('community-caption-in-view')).toBeNull()

    // `preventScroll`: a browser scrolls a focused textarea into view on its own,
    // which a native scroll view does not do for a frame the keyboard shrank.
    act(() => caption.focus({ preventScroll: true }))

    await screen.findByTestId('community-caption-in-view')
    // The marker reads the scroll state; the DOM agrees: the counter and the
    // field are both inside the scroll frame.
    const frame = caption.closest('[data-testid="community-post-sheet-content"]')!
    const scroller = Array.from(frame.querySelectorAll<HTMLElement>('div')).find(
      (node) => node.scrollHeight > node.clientHeight && node.contains(caption)
    )!
    const visible = scroller.getBoundingClientRect()
    for (const node of [screen.getByTestId('community-caption-count'), caption]) {
      const rect = node.getBoundingClientRect()
      expect(rect.top).toBeGreaterThanOrEqual(visible.top - 1)
      expect(rect.bottom).toBeLessThanOrEqual(visible.bottom + 1)
    }
  })

  it('6.7b-MOB-076 a member who scrolls away from the focused field stays where they scrolled', async () => {
    // Writing alt text means looking at the photo above the field. The reveal
    // runs on focus and when the frame or the field changes size; a scroll the
    // member makes must not snap the frame back to the field.
    // Tall enough for the whole photo section, short enough that the caption
    // starts below the frame.
    await setViewport(414, 600)
    renderSheet()
    const caption = screen.getByTestId('community-caption-input')
    await waitFor(() =>
      expect(screen.getByTestId('community-post-sheet-content')).toBeVisible()
    )
    act(() => caption.focus({ preventScroll: true }))
    await screen.findByTestId('community-caption-in-view')
    const frame = caption.closest('[data-testid="community-post-sheet-content"]')!
    const scroller = Array.from(frame.querySelectorAll<HTMLElement>('div')).find(
      (node) => node.scrollHeight > node.clientHeight && node.contains(caption)
    )!
    expect(scroller.scrollTop).toBeGreaterThan(0)

    // The member scrolls back up to the top, the field still focused.
    act(() => {
      scroller.scrollTop = 0
      scroller.dispatchEvent(new Event('scroll'))
    })
    await waitFor(() =>
      expect(screen.queryByTestId('community-caption-in-view')).toBeNull()
    )
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200))
    })

    expect(scroller.scrollTop).toBe(0)
    expect(document.activeElement).toBe(caption)
    // The marker automation reads: the whole photo section is in the frame.
    expect(screen.getByTestId('community-photo-in-view')).toBeInTheDocument()
    expect(screen.getByTestId('community-pick-image-button')).toBeVisible()
  })
})

describe('6.15 CommunityPostSheet at the largest text sizes', () => {
  afterEach(async () => {
    await setViewport(414, 896)
  })

  // Story 6.15 F-00i: at Android 2.0 "0 of 280 characters" ran past the sheet edge beside
  // the description label. A narrow window stands in for the larger text: the counter wraps
  // below the label and stays inside the sheet.
  it('6.15-MOB-WRAP-02 wraps the caption counter below its label inside a narrow sheet', async () => {
    await setViewport(180, 896)
    renderSheet()
    const count = screen.getByTestId('community-caption-count')
    const caption = screen.getByTestId('community-caption-input')
    await waitFor(() => expect(count).toBeVisible())
    const field = caption.getBoundingClientRect()
    const counter = count.getBoundingClientRect()
    const label = screen.getByText('Description (optional)').getBoundingClientRect()
    expect(counter.right).toBeLessThanOrEqual(field.right + 0.5)
    expect(counter.left).toBeGreaterThanOrEqual(field.left - 0.5)
    // Wrapped onto its own line: native text does not shrink in a row the way web text does,
    // so on a device a counter beside the label is the one that ran past the edge.
    expect(counter.top).toBeGreaterThanOrEqual(label.bottom - 0.5)
  })
})
