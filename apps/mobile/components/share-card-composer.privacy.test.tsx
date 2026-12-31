// Learning path Step 101: Cover faces in the native Community Share card.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-101-cover-faces-in-the-native-community-share-card
import type * as ReactNativeModule from 'react-native'
import type * as EdgeToEdgeModalModule from './edge-to-edge-modal'
import type * as FacePrivacyModule from '../src/lib/share-card-face-privacy'
import { Buffer } from 'buffer'
import { PNG } from 'pngjs/browser'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import {
  ResponseError,
  SHARE_CARD_MAX_BYTES,
  abortError,
  decodeShareCardBase64,
  validateShareCardPng,
  type PreparedShareCard,
  type ShareCardSource,
} from '@couture/api-client'
import { SHARE_CARD_FACE_COVER_COLOR } from '@couture/utils'
import { preparedShareCardFixture as card } from '@couture/api-client/testing/share-card-fixture'
import i18n from '@/src/lib/i18n'
import { ShareCardSourceAccess } from '@/src/lib/share-card-source-access'
import { sha256Hex } from '@/src/lib/share-card-digest'
import { setViewport } from '@/src/test-utils/viewport'
import { drainMacrotask } from '@/src/test-utils/drain-macrotask'
import { nativeShareCardSavePending } from '@/src/lib/share-card-save-operations'

const loadMocks = vi.hoisted(() => {
  process.env.EXPO_OS = 'ios'
  return () =>
    import('./share-card-composer.test-boundary.js').then(
      ({ composerMocks }) => composerMocks
    )
})
vi.mock('../src/lib/share-card-face-privacy.js', async (original) => {
  const actual = await original<typeof FacePrivacyModule>()
  // The encoder is pure JavaScript here, and V8 coverage makes one 1080x1350 render about eight
  // times slower. Each distinct card and cover list runs the real encoder once, and a later request
  // for the same one gets its result. The JavaScript encoder has no platform branch.
  const renders = new Map<
    string,
    Awaited<ReturnType<typeof actual.coverShareCardFaces>>
  >()
  const renderOnce: typeof actual.coverShareCardFaces = async (card, covers, signal) => {
    const key = JSON.stringify([card, covers])
    const rendered = renders.get(key)
    if (!rendered) {
      const result = await actual.coverShareCardFaces(card, covers, signal)
      renders.set(key, result)
      return result
    }
    // The real encoder yields before it answers, and rejects a caller that has left.
    await new Promise((resolve) => setTimeout(resolve, 0))
    if (signal.aborted) throw abortError('Face cover preview cancelled')
    return rendered
  }
  return { ...actual, coverShareCardFaces: vi.fn(renderOnce) }
})
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }))
vi.mock('@/src/lib/use-share-card-status-bar', () => ({
  useShareCardStatusBar: (open: boolean) => open,
}))
vi.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en', regionCode: 'US' }],
}))
vi.mock('@/src/lib/mobile-auth', async () => (await loadMocks()).mobileAuth())
vi.mock('@/src/lib/share-cards', async () => (await loadMocks()).shareCards())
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

import { coverShareCardFaces } from '../src/lib/share-card-face-privacy'
import { ShareCardComposer } from './share-card-composer'
import {
  boundary,
  changeIdentity,
  deferred,
  installComposerHooks,
  purposes,
  ready,
  setOS,
  settleShareAttempt,
  shareCaptures,
} from './share-card-composer.test-support'

installComposerHooks()
afterEach(async () => {
  boundary.exposeImageSource = false
  // Back to the real encoder.
  vi.mocked(coverShareCardFaces).mockReset()
  // A test that shrinks the window would otherwise leave the next one with another layout, and so
  // with other covers.
  await setViewport(414, 896)
})

const community = { kind: 'community_post', postId: 'synthetic-photo' } as const
const click = async (id: string) =>
  userEvent.click(await screen.findByTestId(`share-card-${id}`))

function composer(
  source: ShareCardSource = community,
  overrides: Partial<React.ComponentProps<typeof ShareCardComposer>> = {}
) {
  return <ShareCardComposer open source={source} onClose={vi.fn()} {...overrides} />
}

async function openEditor(
  options: Partial<React.ComponentProps<typeof ShareCardComposer>> = {}
) {
  boundary.capabilities.mockResolvedValue({ nativeShare: true })
  boundary.exposeImageSource = true
  const view = render(composer(community, options))
  await ready()
  await waitFor(() =>
    expect(screen.getByTestId('share-card-share')).not.toHaveAttribute(
      'aria-disabled',
      'true'
    )
  )
  const save = screen.getByTestId('share-card-save')
  const share = screen.getByTestId('share-card-share')
  const cancel = screen.getByTestId('share-card-cancel')
  expect(
    save.compareDocumentPosition(share) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy()
  expect(
    share.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy()
  await click('hide-faces')
  await screen.findByTestId('share-card-cover-area')
  return view
}

async function placeCoverWithButtons() {
  const moveMarker = await screen.findByTestId('share-card-move-marker')
  expect(moveMarker).toHaveAccessibleName()
  await userEvent.click(moveMarker)
  const markCorner = screen.getByTestId('share-card-mark-corner')
  expect(markCorner).toHaveAccessibleName()
  expect(screen.getByTestId('share-card-marker-right')).toHaveAccessibleName()
  expect(screen.getByTestId('share-card-marker-down')).toHaveAccessibleName()
  await userEvent.click(markCorner)
  await click('marker-right')
  await click('marker-down')
  await userEvent.click(markCorner)
}

/**
 * Places one cover with two photo-local touches, the input path 101-GEOMETRY proves. Tests whose
 * subject is not cover placement use it: every Playwright click costs 0.5 to 2.5 s on a loaded
 * host, and the five clicks of the button path alone took up to 11.6 s of a 15 s budget. A touch
 * before the photo frame has its layout is ignored, so the first corner retries until it lands.
 */
async function placeCoverWithTouches() {
  const touchAt = (share: number) => {
    const area = screen.getByTestId('share-card-cover-area')
    const { width, height } = area.getBoundingClientRect()
    touchPhoto(area, width * share, height * share)
  }
  const status = () => screen.getByTestId('share-card-cover-status')
  await waitFor(() => {
    touchAt(0.2)
    expect(status()).toHaveTextContent('First corner placed. Choose the opposite corner.')
  })
  touchAt(0.4)
  expect(status()).toHaveTextContent('1 cover placed.')
}

async function editedPreview() {
  const prefix = 'data:image/png;base64,'
  const preview = await waitFor(() => {
    const candidate = screen.getByTestId('share-card-preview-image')
    expect(candidate.getAttribute('data-preview-uri')).not.toBe(prefix + card.pngBase64)
    return candidate
  })
  const uri = preview.getAttribute('data-preview-uri')
  expect(uri).toMatch(/^data:image\/png;base64,/)
  return { preview, edited: uri!.slice(prefix.length) }
}

async function loadEditedPreview() {
  await click('review-covers')
  const { preview, edited } = await editedPreview()
  expectExportsBlocked()
  fireEvent.load(preview)
  await waitFor(() =>
    expect(screen.getByTestId('share-card-save')).not.toHaveAttribute(
      'aria-disabled',
      'true'
    )
  )
  return edited
}

function touchPhoto(area: HTMLElement, locationX: number, locationY: number) {
  // React Native Web forwards a MouseEvent. Supply the photo-local native touch offsets.
  const event = new MouseEvent('click', { bubbles: true })
  Object.defineProperties(event, {
    locationX: { value: locationX },
    locationY: { value: locationY },
  })
  fireEvent(area, event)
}

let originalPixels: ReturnType<typeof PNG.sync.read> | undefined
/** The cover the marker buttons place: from the middle of the photo, one step each way. */
const BUTTON_COVER = { x: 540, y: 690, width: 47, height: 45 }

/** The cover of two touches at two and four tenths of the photo, at the default window size. */
const TOUCH_COVER = { x: 259, y: 419, width: 188, height: 181 }

/** The card before any cover, decoded once: a decode is slow under coverage. */
const originalRaster = () =>
  (originalPixels ??= PNG.sync.read(Buffer.from(card.pngBase64, 'base64')))

const coverPixel = [...Buffer.from(SHARE_CARD_FACE_COVER_COLOR.slice(1), 'hex'), 255]

function pixel(png: { width: number; data: Buffer }, x: number, y: number) {
  const offset = (y * png.width + x) * 4
  return [...png.data.subarray(offset, offset + 4)]
}

/** The real encoder's picture of the button cover, painted once before the tests. */
let painted: Awaited<ReturnType<typeof coverShareCardFaces>> | undefined

const requestedCovers = () => vi.mocked(coverShareCardFaces).mock.calls.at(-1)?.[1]

function expectExportsBlocked() {
  for (const action of ['share', 'save']) {
    const button = screen.queryByTestId(`share-card-${action}`)
    if (button) expect(button).toHaveAttribute('aria-disabled', 'true')
  }
}

describe('Step 101 native photo privacy', () => {
  // The render and the decode that the pixel checks share. Under coverage they cost seconds on a slow
  // runner, so they are prepared once, outside the time of any one test.
  beforeAll(async () => {
    originalRaster()
    const { signal } = new AbortController()
    painted = await coverShareCardFaces(card, [BUTTON_COVER], signal)
    await coverShareCardFaces(card, [TOUCH_COVER], signal)
  })

  it('101-OWNER: outfits keep the original action without a face editor', async () => {
    render(composer({ kind: 'outfit', recommendationId: 'synthetic-outfit' }))
    await ready()
    expect(screen.queryByTestId('share-card-hide-faces')).not.toBeInTheDocument()
    await click('save')
    await waitFor(() => expect(boundary.save).toHaveBeenCalledOnce())
    expect(boundary.save.mock.calls[0]?.[0]).toEqual(card)
  })

  it('101-A11Y: retains the card description and explains an aligned second corner', async () => {
    await openEditor()
    expect(screen.getByRole('img', { name: card.accessibilityLabel })).toBeInTheDocument()
    await click('move-marker')
    await click('mark-corner')
    await click('marker-right')
    await click('mark-corner')
    expect(screen.getByTestId('share-card-cover-status')).toHaveTextContent(
      'Choose a corner diagonally opposite the first.'
    )
    expect(screen.queryByTestId('share-card-cover-1')).not.toBeInTheDocument()
    expectExportsBlocked()
    await click('marker-down')
    await click('mark-corner')
    expect(screen.getByTestId('share-card-cover-status')).toHaveTextContent(
      '1 cover placed.'
    )
    expect(screen.getByTestId('share-card-cover-1')).toBeInTheDocument()
  })

  it('101-GEOMETRY: applies photo-local touches and ignores invalid native coordinates', async () => {
    await setViewport(320, 600)
    await openEditor()
    const area = screen.getByTestId('share-card-cover-area')
    // The observer delivers the native layout after the DOM has mounted.
    await act(async () => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
      await drainMacrotask()
    })
    const { width, height } = area.getBoundingClientRect()
    expect(width).toBeGreaterThan(0)
    expect(height).toBeGreaterThan(0)
    const firstCorner = 'First corner placed. Choose the opposite corner.'
    touchPhoto(area, width * 0.2, height * 0.2)
    expect(screen.getByTestId('share-card-cover-status')).toHaveTextContent(firstCorner)

    for (const [x, y] of [
      [Number.NaN, height / 2],
      [width / 2, Number.POSITIVE_INFINITY],
      [-1, height / 2],
      [width / 2, -1],
      [width + 2, height / 2],
      [width / 2, height + 2],
    ] as const) {
      touchPhoto(area, x, y)
      expect(screen.getByTestId('share-card-cover-status')).toHaveTextContent(firstCorner)
      expect(screen.queryByTestId('share-card-cover-1')).not.toBeInTheDocument()
    }
    touchPhoto(area, width * 0.4, height * 0.4)
    expect(screen.getByTestId('share-card-cover-status')).toHaveTextContent(
      '1 cover placed.'
    )
    // This window size has a cover of its own that no other test asks for. The rectangle is what
    // this test is about, so the encoder answers with the picture painted before the tests.
    vi.mocked(coverShareCardFaces).mockResolvedValueOnce(painted!)
    await loadEditedPreview()
    // Touches at two and four tenths of the Template 1 photo, which starts at 72, 240 and is
    // 936 by 900 card pixels. The frame's layout rounds by up to 2 px.
    const [cover, ...others] = requestedCovers() ?? []
    expect(others).toEqual([])
    for (const [edge, expected] of [
      [cover!.x, 259],
      [cover!.y, 420],
      [cover!.x + cover!.width, 446],
      [cover!.y + cover!.height, 600],
    ] as const) {
      expect(Number.isInteger(edge)).toBe(true)
      expect(Math.abs(edge - expected)).toBeLessThanOrEqual(2)
    }
  })

  it('101-EDIT: Undo cancels an unfinished corner and removes only the last completed cover', async () => {
    await openEditor()
    await placeCoverWithButtons()
    await click('mark-corner')
    expect(screen.getByTestId('share-card-review-covers')).toHaveAttribute(
      'aria-disabled',
      'true'
    )
    await click('undo-cover')
    expect(screen.getByTestId('share-card-cover-status')).toHaveTextContent(
      '1 cover placed.'
    )
    expect(screen.getByTestId('share-card-cover-1')).toBeInTheDocument()

    await click('mark-corner')
    await click('marker-right')
    await click('marker-down')
    await click('mark-corner')
    expect(screen.getByTestId('share-card-cover-status')).toHaveTextContent(
      '2 covers placed.'
    )
    expect(screen.getByTestId('share-card-cover-2')).toBeInTheDocument()
    await click('undo-cover')
    expect(screen.getByTestId('share-card-cover-status')).toHaveTextContent(
      '1 cover placed.'
    )
    expect(screen.getByTestId('share-card-cover-1')).toBeInTheDocument()
    expect(screen.queryByTestId('share-card-cover-2')).not.toBeInTheDocument()
    expectExportsBlocked()

    await loadEditedPreview()
    expect(coverShareCardFaces).toHaveBeenCalledOnce()
    // Only the first cover is left. The second one is gone.
    expect(requestedCovers()).toEqual([BUTTON_COVER])
    await click('edit-covers')
    await waitFor(() => expect(boundary.focus).toHaveBeenLastCalledWith(55))
    expect(screen.getByTestId('share-card-cover-1')).toBeInTheDocument()
    expectExportsBlocked()
    expect(purposes()).toEqual(['preview'])
    expect(boundary.write).not.toHaveBeenCalled()
    expect(boundary.save).not.toHaveBeenCalled()
  })

  it('101-EDIT: an edited preview image error requires a new image load before export', async () => {
    await openEditor()
    await placeCoverWithTouches()
    await click('review-covers')
    const { preview, edited } = await editedPreview()
    fireEvent.error(preview)
    await screen.findByTestId('share-card-retry-preview')
    await waitFor(() => expect(boundary.focus).toHaveBeenLastCalledWith(52))
    expectExportsBlocked()
    expect(boundary.write).not.toHaveBeenCalled()
    expect(boundary.save).not.toHaveBeenCalled()
    expect(purposes()).toEqual(['preview'])

    fireEvent.load(screen.getByTestId('share-card-preview-image'))
    await click('retry-preview')
    const replacement = await editedPreview()
    expect(replacement.edited).toBe(edited)
    expectExportsBlocked()
    fireEvent.load(replacement.preview)
    await click('save')
    await waitFor(() => expect(boundary.save).toHaveBeenCalledOnce())
    expect(boundary.save.mock.calls[0]?.[0]).toMatchObject({ pngBase64: edited })
    expect(purposes()).toEqual(['preview', 'save'])
  })

  it.each(['ios', 'android'] as const)(
    '101-BYTES %s: the loaded edited PNG goes to both handoffs after original authorization',
    async (os) => {
      setOS(os)
      if (os === 'android')
        boundary.shareFile.mockResolvedValue({
          target: 'other',
          outcome: 'target_chosen',
        })
      await openEditor()
      expectExportsBlocked()
      await placeCoverWithButtons()
      expectExportsBlocked()
      const edited = await loadEditedPreview()
      const bytes = decodeShareCardBase64(edited)
      expect(bytes.length).toBeLessThanOrEqual(SHARE_CARD_MAX_BYTES)
      validateShareCardPng(bytes)
      const editedSha256 = await sha256Hex(bytes)
      expect(editedSha256).not.toBe(card.sha256)

      const source = originalRaster()
      const output = PNG.sync.read(Buffer.from(bytes))
      expect(pixel(output, 545, 695)).toEqual(coverPixel)
      expect(pixel(output, 545, 695)).not.toEqual(pixel(source, 545, 695))
      expect(pixel(output, 25, 25)).toEqual(pixel(source, 25, 25))
      expect(pixel(output, 525, 675)).toEqual(pixel(source, 525, 675))

      await click('save')
      await waitFor(() => expect(boundary.save).toHaveBeenCalledOnce())
      expect(boundary.save.mock.calls[0]?.[0]).toMatchObject({
        pngBase64: edited,
        sha256: editedSha256,
      })
      const [saveRequest] = boundary.prepare.mock.calls[1]!
      expect(saveRequest).toEqual({
        source: community,
        locale: 'en-US',
        watermark: true,
        expectedSha256: card.sha256,
        purpose: 'save',
      })
      expect(boundary.permission.mock.invocationCallOrder[0]!).toBeLessThan(
        boundary.prepare.mock.invocationCallOrder[1]!
      )

      await waitFor(() =>
        expect(screen.getByTestId('share-card-share')).not.toHaveAttribute(
          'aria-disabled',
          'true'
        )
      )
      await click('share')
      await waitFor(() => expect(boundary.shareFile).toHaveBeenCalledOnce())
      const [uri, passedDigest] = boundary.shareFile.mock.calls[0] as [string, string]
      expect(passedDigest).toBe(editedSha256)
      expect(boundary.files.get(uri)).toBe(edited)
      expect(boundary.prepare.mock.calls[2]?.[0]).toEqual({
        ...saveRequest,
        purpose: 'share',
      })
      await settleShareAttempt()
    }
  )

  it('101-EDIT: undoing the final cover keeps both handoffs blocked until Use original', async () => {
    await openEditor()
    await placeCoverWithTouches()
    await click('undo-cover')
    await waitFor(() => expect(boundary.focus).toHaveBeenLastCalledWith(49))
    expect(screen.getByTestId('share-card-cover-status')).toHaveTextContent(
      '0 covers placed.'
    )
    expect(screen.queryByTestId('share-card-cover-1')).not.toBeInTheDocument()
    expect(screen.getByTestId('share-card-review-covers')).toHaveAttribute(
      'aria-disabled',
      'true'
    )
    expectExportsBlocked()
    expect(boundary.write).not.toHaveBeenCalled()
    expect(purposes()).toEqual(['preview'])
    await click('use-original')
    await screen.findByTestId('share-card-preview-loaded')
    expect(screen.getByTestId('share-card-preview-image')).toHaveAttribute(
      'data-preview-uri',
      `data:image/png;base64,${card.pngBase64}`
    )
    await click('save')
    await waitFor(() => expect(boundary.save).toHaveBeenCalledOnce())
    expect(boundary.save.mock.calls[0]?.[0]).toEqual(card)
  })

  it('101-OWNER: a retired source cannot restore a loaded edited preview', async () => {
    const access = new ShareCardSourceAccess(true)
    await openEditor({ sourceAccess: access })
    await placeCoverWithTouches()
    await loadEditedPreview()
    const load = boundary.imageLoads.at(-1)
    expect(load).toBeDefined()

    act(() => access.retire())
    await screen.findByTestId('share-card-error')
    act(() => {
      access.update(true)
      load!()
    })
    expect(screen.queryByTestId('share-card-preview-image')).not.toBeInTheDocument()
    expect(screen.queryByTestId('share-card-edit-covers')).not.toBeInTheDocument()
    expect(screen.getByTestId('share-card-use-original')).toHaveAttribute(
      'aria-disabled',
      'true'
    )
    expectExportsBlocked()
    expect(purposes()).toEqual(['preview'])
    expect(boundary.write).not.toHaveBeenCalled()
    expect(boundary.save).not.toHaveBeenCalled()
  })

  it('101-OWNER: sign-out during Share authorization drops its late success', async () => {
    await openEditor()
    await placeCoverWithTouches()
    await loadEditedPreview()
    const authorization = deferred<PreparedShareCard>()
    boundary.prepare.mockReturnValueOnce(authorization.promise)
    await click('share')
    await waitFor(() => expect(purposes()).toEqual(['preview', 'share']))
    const signal = boundary.prepare.mock.calls[1]?.[1] as AbortSignal
    changeIdentity(null)
    await act(async () => {
      authorization.resolve(card)
      await authorization.promise
    })
    await settleShareAttempt()
    expect(signal.aborted).toBe(true)
    expect(boundary.write).not.toHaveBeenCalled()
    expect(boundary.shareFile).not.toHaveBeenCalled()
    expect(shareCaptures()).toEqual([])
  })

  it('101-ASYNC: late photo permission cannot authorize the previous source', async () => {
    const view = await openEditor()
    await placeCoverWithTouches()
    await loadEditedPreview()
    const permission = deferred<{ granted: boolean; canAskAgain: boolean }>()
    boundary.permission.mockReturnValueOnce(permission.promise)
    await click('save')
    await waitFor(() => expect(boundary.permission).toHaveBeenCalledExactlyOnceWith(true))
    view.rerender(composer({ ...community, postId: 'second-synthetic-photo' }))
    await act(async () => {
      permission.resolve({ granted: true, canAskAgain: true })
      await permission.promise
    })
    await ready()
    expect(boundary.save).not.toHaveBeenCalled()
    expect(purposes()).toEqual(['preview', 'preview'])
    expect(nativeShareCardSavePending()).toBe(false)
  })

  it('101-EDIT: encoder failure preserves privacy and Retry requires the new image load', async () => {
    await openEditor()
    await waitFor(() => expect(boundary.focus).toHaveBeenCalledWith(55))
    await placeCoverWithTouches()
    vi.mocked(coverShareCardFaces).mockRejectedValueOnce(
      new Error('synthetic encode failure')
    )
    await click('review-covers')
    await screen.findByTestId('share-card-retry-preview')
    await waitFor(() => expect(boundary.focus).toHaveBeenCalledWith(52))
    expectExportsBlocked()
    expect(purposes()).toEqual(['preview'])
    expect(boundary.write).not.toHaveBeenCalled()

    await click('retry-preview')
    await waitFor(() =>
      expect(screen.getByTestId('share-card-preview-image')).not.toHaveAttribute(
        'data-preview-uri',
        `data:image/png;base64,${card.pngBase64}`
      )
    )
    expectExportsBlocked()
    fireEvent.load(screen.getByTestId('share-card-preview-image'))
    await click('save')
    await waitFor(() => expect(boundary.save).toHaveBeenCalledOnce())
    expect(boundary.save.mock.calls[0]?.[0].sha256).not.toBe(card.sha256)
  })

  // PR 337 mobile coverage red (job 143090474373): the failure handler asked for the Retry focus
  // in the next frame, and a frame that ran before React committed the failed render read the
  // Retry button's ref while it was still unattached, so focus went nowhere (tag 41 here). Every
  // frame runs at once in this case, which is the worst order a device can produce.
  it('101-EDIT: an encoder failure focuses Retry even when the next frame runs before the commit', async () => {
    await openEditor()
    await waitFor(() => expect(boundary.focus).toHaveBeenCalledWith(55))
    await placeCoverWithButtons()
    vi.mocked(coverShareCardFaces).mockRejectedValueOnce(
      new Error('synthetic encode failure')
    )
    boundary.focus.mockClear()
    const frame = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback: FrameRequestCallback) => {
        callback(performance.now())
        return 0
      })
    try {
      await click('review-covers')
      await screen.findByTestId('share-card-retry-preview')
      await waitFor(() => expect(boundary.focus).toHaveBeenCalledWith(52))
    } finally {
      frame.mockRestore()
    }
    expect(boundary.focus).not.toHaveBeenCalledWith(41)
    expectExportsBlocked()
  })

  it('101-OWNER: same-source re-verification preserves intent and revokes approval', async () => {
    const access = new ShareCardSourceAccess(true)
    await openEditor({ sourceAccess: access })
    await placeCoverWithTouches()
    const firstEdited = await loadEditedPreview()
    const authorization = deferred<PreparedShareCard>()
    boundary.prepare.mockReturnValueOnce(authorization.promise)
    await click('share')
    await waitFor(() => expect(purposes()).toEqual(['preview', 'share']))
    act(() => access.update(false))
    await act(async () => {
      authorization.resolve(card)
      await authorization.promise
    })
    await settleShareAttempt()
    expect(boundary.write).not.toHaveBeenCalled()
    expect(boundary.shareFile).not.toHaveBeenCalled()
    expectExportsBlocked()

    act(() => access.update(true))
    await screen.findByTestId('share-card-cover-area')
    expectExportsBlocked()
    expect(screen.queryByTestId('share-card-edit-covers')).not.toBeInTheDocument()
    fireEvent.load(screen.getByTestId('share-card-preview-image'))
    expect(await loadEditedPreview()).toBe(firstEdited)
    expect(purposes()).toEqual(['preview', 'share', 'preview'])
  })

  it.each([
    ['denied source', 403],
    ['stale preview', 409],
  ] as const)(
    '101-OWNER: %s during edited Save keeps Refresh enabled and requires a fresh review',
    async (_case, status) => {
      await openEditor()
      await placeCoverWithTouches()
      await loadEditedPreview()
      boundary.prepare.mockRejectedValueOnce(
        new ResponseError(new Response(null, { status }))
      )

      await click('save')
      await screen.findByTestId('share-card-error')
      expect(purposes()).toEqual(['preview', 'save'])
      expect(boundary.save).not.toHaveBeenCalled()
      expectExportsBlocked()

      const refresh = await screen.findByTestId('share-card-refresh')
      expect(refresh).not.toHaveAttribute('aria-disabled', 'true')
      await userEvent.click(refresh)
      await screen.findByTestId('share-card-cover-area')
      expect(purposes()).toEqual(['preview', 'save', 'preview'])
      expect(boundary.prepare).toHaveBeenLastCalledWith(
        { source: community, locale: 'en-US', watermark: true, purpose: 'preview' },
        expect.any(AbortSignal)
      )
      fireEvent.load(screen.getByTestId('share-card-preview-image'))
      expect(screen.getByTestId('share-card-use-original')).toBeInTheDocument()
      expect(screen.queryByTestId('share-card-edit-covers')).not.toBeInTheDocument()
      expectExportsBlocked()
      expect(boundary.save).not.toHaveBeenCalled()
    }
  )

  it('101-ASYNC: denied photo permission never authorizes Save', async () => {
    await openEditor()
    await placeCoverWithTouches()
    await loadEditedPreview()
    boundary.permission.mockResolvedValueOnce({ granted: false, canAskAgain: true })
    await click('save')
    await screen.findByTestId('share-card-error')
    expect(purposes()).toEqual(['preview'])
    expect(boundary.save).not.toHaveBeenCalled()
  })

  it('101-ASYNC: a pending Share owns its file until settlement through sign-out', async () => {
    await openEditor()
    await placeCoverWithTouches()
    const edited = await loadEditedPreview()
    const settlement = deferred<{ target: string; outcome: string }>()
    boundary.shareFile.mockReturnValueOnce(settlement.promise)
    await click('share')
    await waitFor(() => expect(boundary.shareFile).toHaveBeenCalledOnce())
    const [uri] = boundary.shareFile.mock.calls[0] as [string]
    expect(nativeShareCardSavePending()).toBe(true)
    expect(boundary.files.get(uri)).toBe(edited)
    changeIdentity(null)
    await act(async () => {
      settlement.resolve({ target: 'none', outcome: 'cancelled' })
      await settlement.promise
    })
    await settleShareAttempt()
    expect(boundary.files.get(uri)).toBe(edited)
    expect(nativeShareCardSavePending()).toBe(false)
    expect(shareCaptures()).toEqual([])
  })

  it.each(['owned', 'retired', 'reverified'] as const)(
    '101-SETTLEMENT: an iOS edited Share cancels with %s access',
    async (ownership) => {
      const access = new ShareCardSourceAccess(true)
      await openEditor({ sourceAccess: access })
      await placeCoverWithTouches()
      const edited = await loadEditedPreview()
      const editedSha256 = await sha256Hex(decodeShareCardBase64(edited))
      const settlement = deferred<{ target: 'none'; outcome: 'cancelled' }>()
      boundary.shareFile.mockReturnValueOnce(settlement.promise)

      await click('share')
      await waitFor(() => expect(boundary.shareFile).toHaveBeenCalledOnce())
      const [uri, digest] = boundary.shareFile.mock.calls[0] as [string, string]
      expect(digest).toBe(editedSha256)
      expect(digest).not.toBe(card.sha256)
      expect(boundary.files.get(uri)).toBe(edited)
      expect(boundary.prepare.mock.calls[1]?.[0]).toMatchObject({
        source: community,
        expectedSha256: card.sha256,
        purpose: 'share',
      })
      expect(nativeShareCardSavePending()).toBe(true)
      expect(screen.getByTestId('share-card-feedback').textContent).toBe(
        i18n.t('shareCard.sharing')
      )
      expectExportsBlocked()
      boundary.focus.mockClear()
      boundary.announce.mockClear()

      if (ownership === 'retired') act(() => access.retire())
      if (ownership === 'reverified') {
        act(() => access.suspendAfterInactive())
        await waitFor(() =>
          expect(screen.queryByTestId('share-card-edit-covers')).not.toBeInTheDocument()
        )
        act(() => access.update(true))
        await screen.findByTestId('share-card-cover-area')
        fireEvent.load(screen.getByTestId('share-card-preview-image'))
        expect(nativeShareCardSavePending()).toBe(true)
        expectExportsBlocked()
      }

      await act(async () => {
        settlement.resolve({ target: 'none', outcome: 'cancelled' })
        await settlement.promise
      })
      await settleShareAttempt()
      expect(nativeShareCardSavePending()).toBe(false)
      expect(boundary.files.get(uri)).toBe(edited)
      expect(boundary.shareFile).toHaveBeenCalledOnce()
      expect(boundary.write).toHaveBeenCalledOnce()
      expect(boundary.save).not.toHaveBeenCalled()
      expect(purposes()).toEqual(
        ownership === 'reverified'
          ? ['preview', 'share', 'preview']
          : ['preview', 'share']
      )

      const closed = i18n.t('shareCard.shareClosed')
      if (ownership === 'owned') {
        expect(screen.getByTestId('share-card-feedback').textContent).toBe(closed)
        expect(boundary.announce).toHaveBeenCalledWith(closed, { queue: true })
        await waitFor(() => expect(boundary.focus).toHaveBeenLastCalledWith(45))
        expect(screen.getByTestId('share-card-preview-image')).toHaveAttribute(
          'data-preview-uri',
          `data:image/png;base64,${edited}`
        )
        for (const action of ['save', 'share'])
          expect(screen.getByTestId(`share-card-${action}`)).not.toHaveAttribute(
            'aria-disabled',
            'true'
          )
      } else {
        expect(screen.queryByText(closed, { exact: true })).not.toBeInTheDocument()
        expect(boundary.announce).not.toHaveBeenCalledWith(closed, expect.anything())
        expect(boundary.focus).not.toHaveBeenCalledWith(45)
        expect(screen.queryByTestId('share-card-edit-covers')).not.toBeInTheDocument()
        expectExportsBlocked()
      }
    }
  )

  it('101-A11Y: Cancel at 320 px restores the composer opener', async () => {
    await setViewport(320, 600)
    boundary.capabilities.mockResolvedValue({ nativeShare: true })
    const close = vi.fn()
    const restore = vi.fn()
    const view = render(composer(community, { onClose: close, onRestoreFocus: restore }))
    await ready()
    await click('hide-faces')
    await placeCoverWithTouches()
    const cancel = screen.getByTestId('share-card-cancel')
    expect(cancel).toHaveAccessibleName()
    expect(cancel.getBoundingClientRect().width).toBeLessThanOrEqual(320)
    await userEvent.click(cancel)
    expect(close).toHaveBeenCalledOnce()
    view.rerender(composer(community, { open: false, onRestoreFocus: restore }))
    await waitFor(() => expect(restore).toHaveBeenCalledOnce())
    expect(boundary.save).not.toHaveBeenCalled()
    expect(boundary.shareFile).not.toHaveBeenCalled()
  })

  it('101-EDIT: a Share flag refusal preserves the approved edited Save preview', async () => {
    await openEditor()
    await placeCoverWithTouches()
    const edited = await loadEditedPreview()
    boundary.prepare.mockRejectedValueOnce(
      new ResponseError(
        new Response(JSON.stringify({ code: 'share_disabled' }), { status: 403 })
      )
    )
    await click('share')
    await waitFor(() =>
      expect(screen.queryByTestId('share-card-share')).not.toBeInTheDocument()
    )
    expect(screen.queryByTestId('share-card-refresh')).not.toBeInTheDocument()
    expect(screen.getByTestId('share-card-edit-covers')).toBeInTheDocument()
    expect(boundary.write).not.toHaveBeenCalled()
    expect(boundary.shareFile).not.toHaveBeenCalled()

    await click('save')
    await waitFor(() => expect(boundary.save).toHaveBeenCalledOnce())
    expect(boundary.save.mock.calls[0]?.[0]).toMatchObject({
      pngBase64: edited,
      sha256: await sha256Hex(decodeShareCardBase64(edited)),
    })
    expect(purposes()).toEqual(['preview', 'share', 'save'])
  })

  it('101-ASYNC: a Settings grant clears the permission result through re-verification', async () => {
    const access = new ShareCardSourceAccess(true)
    await openEditor({ sourceAccess: access })
    await placeCoverWithTouches()
    const edited = await loadEditedPreview()
    boundary.permission.mockResolvedValueOnce({ granted: false, canAskAgain: false })
    await click('save')
    await click('settings')
    expect(boundary.settings).toHaveBeenCalledOnce()

    const granted = deferred<{ granted: boolean; canAskAgain: boolean }>()
    boundary.permission.mockReturnValueOnce(granted.promise)
    act(() => boundary.appState.forEach((listener) => listener('active')))
    await waitFor(() => expect(boundary.permission).toHaveBeenLastCalledWith(false))
    act(() => access.update(false))
    act(() => access.update(true))
    await screen.findByTestId('share-card-cover-area')
    fireEvent.load(screen.getByTestId('share-card-preview-image'))
    expect(screen.getByTestId('share-card-settings')).toBeInTheDocument()
    expectExportsBlocked()

    await act(async () => {
      granted.resolve({ granted: true, canAskAgain: true })
      await granted.promise
    })
    await waitFor(() =>
      expect(screen.queryByTestId('share-card-settings')).not.toBeInTheDocument()
    )
    expect(boundary.save).not.toHaveBeenCalled()
    expect(await loadEditedPreview()).toBe(edited)
    await click('save')
    await waitFor(() => expect(boundary.save).toHaveBeenCalledOnce())
    expect(boundary.save.mock.calls[0]?.[0]).toMatchObject({ pngBase64: edited })
  })

  it('101-EDIT: offline Share keeps the approved edit for a new explicit attempt', async () => {
    await openEditor()
    await placeCoverWithTouches()
    const edited = await loadEditedPreview()
    const editedSha256 = await sha256Hex(decodeShareCardBase64(edited))
    boundary.prepare.mockRejectedValueOnce(new Error('offline'))

    await click('share')
    await screen.findByTestId('share-card-error')
    await settleShareAttempt()
    expect(boundary.write).not.toHaveBeenCalled()
    expect(boundary.shareFile).not.toHaveBeenCalled()
    expect(screen.getByTestId('share-card-preview-image')).toHaveAttribute(
      'data-preview-uri',
      `data:image/png;base64,${edited}`
    )

    await click('share')
    await waitFor(() => expect(boundary.shareFile).toHaveBeenCalledOnce())
    expect(purposes()).toEqual(['preview', 'share', 'share'])
    const [uri, digest] = boundary.shareFile.mock.calls[0] as [string, string]
    expect(boundary.files.get(uri)).toBe(edited)
    expect(digest).toBe(editedSha256)
    expect(digest).not.toBe(card.sha256)
    await settleShareAttempt()
  })

  it('101-EDIT: failed cache write receives only the edited PNG and opens no sheet', async () => {
    await openEditor()
    await placeCoverWithTouches()
    const edited = await loadEditedPreview()
    boundary.write.mockRejectedValueOnce(new Error('synthetic cache failure'))
    await click('share')
    await screen.findByTestId('share-card-error')
    expect(boundary.write).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/couturecast-card\.png$/),
      edited,
      { encoding: 'base64' }
    )
    expect(boundary.shareFile).not.toHaveBeenCalled()
    expect(boundary.files.size).toBe(0)
    expect(await screen.findByTestId('share-card-edit-covers')).toBeInTheDocument()
  })
})
