// Story CC-9.1 test owner (TEA): native Style my closet panel behavior, races, and save.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import { type ClosetInventoryItem } from '@couture/utils'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import i18n, { initI18n } from '@/src/lib/i18n'
import {
  mobileApplicationUserId,
  mobileIdentityEpoch,
  setMobileAccessTokenResolver,
  setMobileApplicationUserId,
} from '@/src/lib/mobile-auth'
import type * as MobileApi from '@/src/lib/api-client'
import type * as SavedLooks from '@/src/lib/saved-looks'
import type * as PreviewParts from '../preview/guest-preview-parts'
import { StyleClosetEntry } from './style-closet-panel'

const MEMBER_A = 'native-member-a'
const MEMBER_B = 'native-member-b'
const FUTURE = '2099-01-01T00:00:00.000Z'
let restoreToken: (() => void) | undefined

const mocks = vi.hoisted(() => ({
  garments:
    vi.fn<(token: string, signal?: AbortSignal) => Promise<ClosetInventoryItem[]>>(),
  forecast: vi.fn(),
  create: vi.fn(),
  remove: vi.fn(),
  notify: vi.fn(),
  push: vi.fn(),
}))

vi.mock('expo-router', () => ({ router: { push: mocks.push } }))
vi.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en', regionCode: 'US' }],
}))
vi.mock('@/src/lib/wardrobe', () => ({ listGarmentsFromMobile: mocks.garments }))
vi.mock('@/src/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof MobileApi>()),
  createMobileApiClient: () => ({ apiV1RitualGet: mocks.forecast }),
}))
vi.mock('@/src/lib/saved-looks', async (importOriginal) => ({
  ...(await importOriginal<typeof SavedLooks>()),
  createSavedLookFromMobile: mocks.create,
  deleteSavedLookFromMobile: mocks.remove,
  notifyMobileSavedLooksChanged: mocks.notify,
}))
vi.mock('../preview/guest-preview-parts', async (importOriginal) => ({
  ...(await importOriginal<typeof PreviewParts>()),
  SampleGarmentArt: () => null,
}))

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok
    reject = fail
  })
  return { promise, resolve, reject }
}

function piece(
  id: string,
  category: ClosetInventoryItem['category'],
  overrides: Partial<ClosetInventoryItem> = {}
): ClosetInventoryItem {
  return {
    id,
    status: 'ready',
    retentionStatus: 'active',
    category,
    comfortRange: 'mild',
    subtype: null,
    material: null,
    colorFamily: null,
    imageAccess: { url: `https://photos.example/${id}.png`, expiresAt: FUTURE },
    ...overrides,
  }
}

function baseCloset(): ClosetInventoryItem[] {
  return [
    piece('g-jacket-black', 'outerwear', {
      colorFamily: 'black',
      subtype: 'moto-jacket',
    }),
    piece('g-top', 'top', { colorFamily: 'white' }),
    piece('g-bottom', 'bottom', { colorFamily: 'black' }),
    piece('g-boots', 'shoes', { colorFamily: 'black', subtype: 'ankle-boots' }),
    piece('g-heels-untagged', 'shoes', { colorFamily: 'black', subtype: null }),
  ]
}

function entry() {
  const owner = mobileApplicationUserId()!
  const epoch = mobileIdentityEpoch()
  return <StyleClosetEntry key={epoch} owner={owner} epoch={epoch} />
}

async function openPanel() {
  const view = render(entry())
  await userEvent.click(screen.getByTestId('style-closet-open'))
  await screen.findByTestId('style-closet-panel')
  return view
}

async function ask(text: string) {
  const input = screen.getByTestId('style-closet-text')
  await userEvent.clear(input)
  await userEvent.type(input, text)
  await userEvent.click(screen.getByTestId('style-closet-submit'))
}

beforeAll(async () => {
  await initI18n()
})

beforeEach(async () => {
  await i18n.changeLanguage('en-US')
  restoreToken = setMobileAccessTokenResolver(() => 'mobile-fixture-token')
  setMobileApplicationUserId(MEMBER_A)
  mocks.garments.mockReset().mockResolvedValue(baseCloset())
  mocks.forecast.mockReset().mockRejectedValue(new Error('No forecast'))
  mocks.create.mockReset().mockResolvedValue({ id: 'saved-m1', revision: 1 })
  mocks.remove.mockReset().mockResolvedValue(undefined)
  mocks.notify.mockReset()
  mocks.push.mockReset()
})

afterEach(async () => {
  restoreToken?.()
  setMobileApplicationUserId(null)
  await i18n.changeLanguage('en-US')
})

describe('CC-9.1 native StyleClosetPanel', () => {
  it('ST-A1 & save privacy: keeps black jacket, holds out untagged shoes, and omits request text on save', async () => {
    await openPanel()
    await ask('Dinner outside, use my black jacket, no heels')

    const look = await screen.findByTestId('style-closet-look')
    expect(screen.getByTestId('style-closet-notice-held-out')).toBeInTheDocument()
    expect(within(look).getByTestId('style-closet-role-outerwear')).toHaveTextContent(
      'Yours'
    )

    await userEvent.click(within(look).getByTestId('style-closet-save'))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))

    const [payload] = mocks.create.mock.calls[0]!
    expect(payload.lookId).toMatch(/^closet:/)
    expect(payload.anchorGarmentId).toBe('g-jacket-black')
    expect(JSON.stringify(payload)).not.toContain('Dinner outside')
  })

  it('ST-A2, ST-A3 & ST-A4: handles two jackets, partial missing shoes + catalog opt-in, unused words, and weather conflict', async () => {
    // ST-A2: two black jackets -> choose
    mocks.garments.mockResolvedValueOnce([
      ...baseCloset(),
      piece('g-jacket-black-2', 'outerwear', {
        colorFamily: 'black',
        subtype: 'blazer',
      }),
    ])
    const chooseView = await openPanel()
    await ask('use my black jacket')
    expect(await screen.findByTestId('style-closet-issue-choose')).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('style-closet-choose-g-jacket-black-2'))
    expect(
      (await screen.findAllByTestId('style-closet-look')).length
    ).toBeGreaterThanOrEqual(1)
    chooseView.unmount()

    // ST-A3 + ST-A4 + unused words: no shoes, missing forecast, Chicago unused, catalog toggle
    mocks.garments.mockResolvedValue(
      baseCloset().filter((item) => item.category !== 'shoes')
    )
    await openPanel()
    await ask('use my black jacket in Chicago')
    expect(await screen.findByTestId('style-closet-unused')).toHaveTextContent('chicago')
    expect(
      screen.getByTestId('style-closet-notice-forecast-unavailable')
    ).toBeInTheDocument()
    expect(screen.getByTestId('style-closet-missing')).toBeInTheDocument()
    expect(screen.queryByTestId('style-closet-save')).toBeNull()

    await userEvent.click(screen.getByTestId('style-closet-catalog'))
    await waitFor(() =>
      expect(screen.getAllByTestId('style-closet-save').length).toBeGreaterThanOrEqual(1)
    )
    expect(screen.getAllByTestId('style-closet-role-shoes')[0]).toHaveTextContent(
      'Example, not in your closet'
    )
  })

  it('moves to the results on every request', async () => {
    await openPanel()
    const viewportTop = () => {
      let node = screen.getByTestId('style-closet-submit').parentElement!
      while (getComputedStyle(node).overflowY !== 'auto') node = node.parentElement!
      return { node, top: node.getBoundingClientRect().top }
    }
    const resultsOffset = () =>
      screen.getByTestId('style-closet-results-title').getBoundingClientRect().top -
      viewportTop().top

    await ask('dinner in 5 days, no heels, include catalog examples')
    await screen.findAllByTestId('style-closet-look')
    await waitFor(() => expect(Math.abs(resultsOffset())).toBeLessThan(2))
    expect(viewportTop().node.scrollTop).toBeGreaterThan(0)

    // The longer request adds controls above the results, so their old position is wrong.
    await ask('use my black jacket and white top, no heels, include catalog examples')
    await screen.findAllByTestId('style-closet-look')
    await waitFor(() => expect(Math.abs(resultsOffset())).toBeLessThan(2))
  })

  it('blocks save when the closet changed and drops late/stale reads (ST-A9)', async () => {
    // Closet changes before save completes -> save blocked
    mocks.garments
      .mockResolvedValueOnce(baseCloset())
      .mockResolvedValueOnce(baseCloset().filter((item) => item.id !== 'g-boots'))
    const changedView = await openPanel()
    await ask('use my black jacket, no heels')
    const look = await screen.findByTestId('style-closet-look')
    await userEvent.click(within(look).getByTestId('style-closet-save'))
    await waitFor(() => expect(mocks.garments).toHaveBeenCalledTimes(2))
    expect(mocks.create).not.toHaveBeenCalled()
    expect(await screen.findByText(/Your closet changed/i)).toBeInTheDocument()
    changedView.unmount()

    // Late read after account change + overlapping read ordering
    const staleA = deferred<ClosetInventoryItem[]>()
    const freshB = deferred<ClosetInventoryItem[]>()
    mocks.garments
      .mockReset()
      .mockReturnValueOnce(staleA.promise)
      .mockReturnValueOnce(freshB.promise)

    const raceView = await openPanel()
    await waitFor(() => expect(mocks.garments).toHaveBeenCalledTimes(1))

    act(() => {
      setMobileApplicationUserId(null)
      setMobileApplicationUserId(MEMBER_B)
    })
    raceView.rerender(entry())
    await userEvent.click(screen.getByTestId('style-closet-open'))
    await screen.findByTestId('style-closet-panel')
    await waitFor(() => expect(mocks.garments).toHaveBeenCalledTimes(2))

    await act(async () => {
      freshB.resolve([
        piece('b-top', 'top', { colorFamily: 'blue' }),
        piece('b-bottom', 'bottom', { colorFamily: 'black' }),
        piece('b-boots', 'shoes', { subtype: 'ankle-boots' }),
      ])
      await freshB.promise
    })
    await act(async () => {
      staleA.resolve(baseCloset())
      await staleA.promise
    })

    await ask('use my black jacket')
    // Member B owns no black jacket; Member A's stale closet must not leak in
    expect(await screen.findByTestId('style-closet-issue-not-owned')).toBeInTheDocument()
  })

  it('hides the text box in non-English locales', async () => {
    await i18n.changeLanguage('fr-CA')
    await openPanel()

    expect(screen.queryByTestId('style-closet-text')).toBeNull()
    expect(screen.getByTestId('style-closet-controls')).toBeInTheDocument()
  })
})

describe('CC-9.1 native StyleClosetPanel controls', () => {
  it('swaps, saves, undoes and opens a saved look', async () => {
    mocks.garments.mockResolvedValue([
      ...baseCloset(),
      piece('g-top-2', 'top', { colorFamily: 'blue' }),
    ])
    await openPanel()
    await ask('use my black jacket, no heels, prefer white')
    const [look] = await screen.findAllByTestId('style-closet-look')
    await userEvent.click(within(look!).getByTestId('style-closet-swap-top'))
    await userEvent.click(within(look!).getByTestId('style-closet-option-g-top-2'))
    expect(screen.getAllByTestId('style-closet-look')).toHaveLength(1)

    await userEvent.click(screen.getByTestId('style-closet-save'))
    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledTimes(1))
    const [payload] = mocks.create.mock.calls[0]!
    expect(payload.composition.map(({ itemId }: { itemId: string }) => itemId)).toContain(
      'g-top-2'
    )

    await userEvent.click(screen.getByTestId('style-closet-save'))
    await userEvent.click(await screen.findByRole('button', { name: 'View' }))
    await waitFor(() => expect(mocks.push).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByTestId('style-closet-panel')).toBeNull())
  })

  it('edits constraints by hand and keeps them when asked again', async () => {
    await openPanel()
    await ask('use my black jacket, no jackets')
    await screen.findByTestId('style-closet-issue-contradiction')
    await userEvent.click(screen.getByTestId('style-closet-drop-exclude'))
    await screen.findAllByTestId('style-closet-look')
    await userEvent.click(screen.getByTestId('style-closet-include-term'))
    await userEvent.click(screen.getByTestId('style-closet-submit'))
    expect(screen.queryByTestId('style-closet-include-term')).toBeNull()

    await userEvent.click(screen.getByTestId('style-closet-exclude-add'))
    await userEvent.click(screen.getByTestId('style-closet-exclude-option-shoes//'))
    const notice = await screen.findByTestId('style-closet-notice-slot-excluded')
    await userEvent.click(within(notice).getByTestId('style-closet-drop-exclude'))
    expect(await screen.findAllByTestId('style-closet-save')).not.toHaveLength(0)

    await userEvent.click(screen.getByTestId('style-closet-occasion-work'))
    expect(screen.getByTestId('style-closet-results-title')).toHaveTextContent('Work')
    await userEvent.click(screen.getByTestId('style-closet-period-evening'))
    await userEvent.click(screen.getByTestId('style-closet-weather-mild-dry'))
    expect(screen.getByTestId('style-closet-weather-used')).toHaveTextContent('Mild')
  })

  it('lets a held-out piece back in', async () => {
    mocks.garments.mockResolvedValue(baseCloset().filter(({ id }) => id !== 'g-boots'))
    await openPanel()
    await ask('no heels')
    expect(await screen.findByTestId('style-closet-missing')).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('style-closet-held-out'))
    await userEvent.click(screen.getByTestId('style-closet-clear-g-heels-untagged'))
    expect(await screen.findAllByTestId('style-closet-save')).not.toHaveLength(0)
    expect(screen.queryByTestId('style-closet-missing')).toBeNull()
  })

  it('offers a retry when the closet cannot load, and fills an example', async () => {
    mocks.garments.mockReset().mockRejectedValueOnce(new Error('offline'))
    mocks.garments.mockResolvedValue(baseCloset())
    await openPanel()
    expect(await screen.findByTestId('style-closet-load-failed')).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('style-closet-retry'))
    await userEvent.click(screen.getByTestId('style-closet-example-0'))
    await userEvent.click(screen.getByTestId('style-closet-submit'))
    expect(await screen.findByTestId('style-closet-look')).toBeInTheDocument()
  })

  it('does not save a look that was swapped away during the check', async () => {
    const closet = [...baseCloset(), piece('g-top-2', 'top', { colorFamily: 'blue' })]
    const recheck = deferred<ClosetInventoryItem[]>()
    mocks.garments.mockResolvedValueOnce(closet).mockReturnValueOnce(recheck.promise)
    await openPanel()
    await ask('use my black jacket, no heels, prefer white')
    const [look] = await screen.findAllByTestId('style-closet-look')
    await userEvent.click(within(look!).getByTestId('style-closet-save'))
    await waitFor(() => expect(mocks.garments).toHaveBeenCalledTimes(2))
    await userEvent.click(within(look!).getByTestId('style-closet-swap-top'))
    await userEvent.click(within(look!).getByTestId('style-closet-option-g-top-2'))
    await act(async () => {
      recheck.resolve(closet)
      await recheck.promise
    })
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('keeps each look its own save when swaps, saves and Undo overlap', async () => {
    mocks.garments.mockResolvedValue([
      ...baseCloset(),
      piece('g-top-2', 'top', { colorFamily: 'blue' }),
    ])
    mocks.create
      .mockReset()
      .mockRejectedValueOnce(new Error('answer lost'))
      .mockResolvedValueOnce({ id: 'saved-b', revision: 0 })
      .mockResolvedValueOnce({ id: 'saved-a', revision: 0 })
    const removal = deferred<void>()
    mocks.remove.mockReturnValueOnce(removal.promise)
    await openPanel()
    await ask('use my black jacket, no heels, prefer white')
    const [look] = await screen.findAllByTestId('style-closet-look')
    const card = within(look!)
    const swapTo = async (id: string) => {
      await userEvent.click(card.getByTestId('style-closet-swap-top'))
      await userEvent.click(card.getByTestId(`style-closet-option-${id}`))
    }
    const save = async (calls: number) => {
      await userEvent.click(card.getByTestId('style-closet-save'))
      await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(calls))
    }
    await save(1)
    await swapTo('g-top-2')
    await save(2)
    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledTimes(1))
    await swapTo('g-top')
    await save(3)
    const view = await screen.findByRole('button', { name: 'View' })
    const keys = mocks.create.mock.calls.map(
      (call) => (call[1] as { idempotencyKey: string }).idempotencyKey
    )
    expect(keys[2]).toBe(keys[0])
    expect(keys[1]).not.toBe(keys[0])
    await act(async () => {
      removal.resolve()
      await removal.promise
    })
    await userEvent.click(view)
    await waitFor(() => expect(mocks.push).toHaveBeenCalledTimes(1))
    expect(JSON.stringify(mocks.push.mock.calls[0])).toContain('saved-a')
  })
})
