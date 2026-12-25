// Story CC-9.1 test owner (TEA): web Style my closet panel behavior, constraints, races, and save.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SAMPLE_WEATHER, type ClosetInventoryItem } from '@couture/utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getI18n } from '../../../i18n'
import type * as SavedLooksModule from '../../../lib/saved-looks'
import type * as SessionModule from '../../../lib/use-web-session'
import { SavedLookRequestError } from '../../../lib/saved-looks'
import { StyleClosetEntry } from './style-closet-panel'

type CreateLook = typeof SavedLooksModule.createSavedLookFromWeb
type SaveReceipt = Pick<Awaited<ReturnType<CreateLook>>, 'id' | 'revision'>

const api = vi.hoisted(() => ({
  garments: vi.fn<(signal?: AbortSignal) => Promise<ClosetInventoryItem[]>>(),
  ritual: vi.fn(),
  create: vi.fn<(...args: Parameters<CreateLook>) => Promise<SaveReceipt>>(),
  remove: vi.fn(),
  notify: vi.fn(),
  push: vi.fn(),
  scope: 'member-a',
}))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: api.push }) }))
vi.mock('../../../lib/wardrobe', () => ({ listGarmentsFromWeb: api.garments }))
vi.mock('../../../lib/ritual', () => ({ getRitualFromWeb: api.ritual }))
vi.mock('../../../lib/saved-looks', async (importOriginal) => ({
  ...(await importOriginal<typeof SavedLooksModule>()),
  createSavedLookFromWeb: api.create,
  deleteSavedLookFromWeb: api.remove,
  notifySavedLooksChanged: api.notify,
}))
vi.mock('../../../lib/use-web-session', async (importOriginal) => ({
  ...(await importOriginal<typeof SessionModule>()),
  currentWebStyleScope: () => api.scope,
  captureWebStyleBearer: (scope: string) =>
    scope === api.scope ? `bearer-${scope}` : null,
}))

const OWNER_A = 'member-a'
const OWNER_B = 'member-b'
const FUTURE = '2099-01-01T00:00:00.000Z'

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

function mildRitualWeather() {
  const today = new Date().toISOString().slice(0, 10)
  return {
    weather: {
      timezone: 'UTC',
      hourly: [
        {
          forecastAt: `${today}T19:00:00.000Z`,
          temperature: SAMPLE_WEATHER['mild-dry'].feelsLike,
          condition: 'clear',
          ...SAMPLE_WEATHER['mild-dry'],
        },
        {
          forecastAt: `${today}T20:00:00.000Z`,
          temperature: SAMPLE_WEATHER['mild-dry'].feelsLike,
          condition: 'clear',
          ...SAMPLE_WEATHER['mild-dry'],
        },
      ],
    },
  }
}

async function openPanel(owner = OWNER_A, scope = owner) {
  const view = render(<StyleClosetEntry owner={owner} scope={scope} />)
  fireEvent.click(screen.getByTestId('style-closet-open'))
  await screen.findByTestId('style-closet-panel')
  return view
}

function submitRequest(text: string) {
  fireEvent.change(screen.getByTestId('style-closet-text'), { target: { value: text } })
  fireEvent.click(screen.getByTestId('style-closet-submit'))
}

beforeEach(async () => {
  await getI18n().changeLanguage('en-US')
  api.scope = OWNER_A
  api.garments.mockReset().mockResolvedValue(baseCloset())
  api.ritual.mockReset().mockResolvedValue({ weather: null })
  api.create.mockReset().mockResolvedValue({ id: 'saved-1', revision: 1 })
  api.remove.mockReset().mockResolvedValue(undefined)
  api.notify.mockReset()
  api.push.mockReset()
})

afterEach(async () => {
  await getI18n().changeLanguage('en-US')
})

describe('CC-9.1 web StyleClosetPanel', () => {
  it('ST-A1: keeps black jacket, holds out untagged heels, and saves payload with no request text', async () => {
    const promptText = 'Dinner outside, use my black jacket, no heels'
    await openPanel()
    submitRequest(promptText)

    const look = await screen.findByTestId('style-closet-look')
    expect(within(look).getByTestId('style-closet-piece-outerwear')).toHaveAttribute(
      'data-item-id',
      'g-jacket-black'
    )
    expect(within(look).getByTestId('style-closet-piece-shoes')).toHaveAttribute(
      'data-item-id',
      'g-boots'
    )
    expect(screen.getByTestId('style-closet-notice-held-out')).toBeInTheDocument()

    fireEvent.click(within(look).getByTestId('style-closet-save'))
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1))

    const [payload] = api.create.mock.calls[0]!
    expect(payload.source).toBe('style_piece')
    expect(payload.lookId).toMatch(/^closet:/)
    expect(payload.anchorGarmentId).toBe('g-jacket-black')
    expect(JSON.stringify(payload)).not.toContain('Dinner outside')
    expect(JSON.stringify(payload)).not.toContain('no heels')
  })

  it('ST-A2: asks to choose between two black jackets and reports missing when none is owned', async () => {
    api.garments.mockResolvedValue([
      ...baseCloset(),
      piece('g-jacket-black-2', 'outerwear', {
        colorFamily: 'black',
        subtype: 'blazer',
      }),
    ])
    const view = await openPanel()
    submitRequest('use my black jacket')

    expect(await screen.findByTestId('style-closet-issue-choose')).toBeInTheDocument()
    expect(screen.queryByTestId('style-closet-look')).toBeNull()

    fireEvent.click(screen.getByTestId('style-closet-choose-g-jacket-black-2'))
    const looks = await screen.findAllByTestId('style-closet-look')
    expect(looks.length).toBeGreaterThanOrEqual(1)
    for (const look of looks) {
      expect(within(look).getByTestId('style-closet-piece-outerwear')).toHaveAttribute(
        'data-item-id',
        'g-jacket-black-2'
      )
    }
    view.unmount()

    api.garments.mockResolvedValue(
      baseCloset().filter((item) => item.category !== 'outerwear')
    )
    await openPanel()
    submitRequest('use my black jacket')
    expect(await screen.findByTestId('style-closet-issue-not-owned')).toBeInTheDocument()
    expect(screen.queryByTestId('style-closet-look')).toBeNull()
  })

  it('ST-A3: shows partial look without Save when shoes are missing, and labeled catalog shoes after opt-in', async () => {
    api.garments.mockResolvedValue(
      baseCloset().filter((item) => item.category !== 'shoes')
    )
    await openPanel()
    submitRequest('use my black jacket')

    expect(await screen.findByTestId('style-closet-missing')).toBeInTheDocument()
    expect(screen.queryByTestId('style-closet-save')).toBeNull()

    fireEvent.click(screen.getByTestId('style-closet-catalog'))
    await waitFor(() =>
      expect(screen.getAllByTestId('style-closet-save').length).toBeGreaterThanOrEqual(1)
    )
    const [shoes] = screen.getAllByTestId('style-closet-piece-shoes')
    expect(shoes).toHaveAttribute('data-kind', 'catalog')
    expect(shoes).toHaveTextContent(/Example, not in your closet/)
  })

  it('ST-A4 & ST-A5: flags missing forecast, weather conflict, and unused words', async () => {
    api.garments.mockResolvedValue([
      piece('g-tank-hot', 'top', { comfortRange: 'hot', subtype: 'tank' }),
      piece('g-bottom', 'bottom', { comfortRange: 'cool' }),
      piece('g-boots', 'shoes', { comfortRange: 'cool', subtype: 'ankle-boots' }),
    ])
    await openPanel()
    submitRequest('use my tank in Chicago')

    expect(await screen.findByTestId('style-closet-unused')).toHaveTextContent(/chicago/i)
    expect(
      screen.getByTestId('style-closet-notice-forecast-unavailable')
    ).toBeInTheDocument()

    fireEvent.change(screen.getByTestId('style-closet-weather'), {
      target: { value: 'cool-rainy' },
    })
    expect(
      await screen.findByTestId('style-closet-issue-weather-conflict')
    ).toBeInTheDocument()
    expect(screen.queryByTestId('style-closet-look')).toBeNull()
  })

  it('blocks save and refreshes looks when the closet changes before save confirms', async () => {
    api.garments
      .mockResolvedValueOnce(baseCloset())
      .mockResolvedValueOnce(baseCloset().filter((item) => item.id !== 'g-boots'))
    api.ritual.mockResolvedValue(mildRitualWeather())

    await openPanel()
    submitRequest('use my black jacket, no heels')
    const look = await screen.findByTestId('style-closet-look')

    fireEvent.click(within(look).getByTestId('style-closet-save'))
    await waitFor(() => expect(api.garments).toHaveBeenCalledTimes(2))

    expect(api.create).not.toHaveBeenCalled()
    expect(await screen.findByText(/Your closet changed/i)).toBeInTheDocument()
  })

  it('ST-A9: drops a late closet read after account change and ignores an older overlapping read', async () => {
    // 1. Account switch while Member A read is still in flight
    const readA = deferred<ClosetInventoryItem[]>()
    const readB = deferred<ClosetInventoryItem[]>()
    api.garments.mockReturnValueOnce(readA.promise).mockReturnValueOnce(readB.promise)

    const view = await openPanel(OWNER_A, OWNER_A)
    await waitFor(() => expect(api.garments).toHaveBeenCalledTimes(1))

    api.scope = OWNER_B
    view.rerender(<StyleClosetEntry owner={OWNER_B} scope={OWNER_B} />)
    await waitFor(() => expect(api.garments).toHaveBeenCalledTimes(2))

    const closetB = [
      piece('b-top', 'top', { colorFamily: 'blue' }),
      piece('b-bottom', 'bottom', { colorFamily: 'black' }),
      piece('b-boots', 'shoes', { subtype: 'ankle-boots' }),
    ]
    await act(async () => {
      readB.resolve(closetB)
      await readB.promise
    })
    await act(async () => {
      readA.resolve(baseCloset())
      await readA.promise
    })

    submitRequest('dinner')
    const lookB = await screen.findByTestId('style-closet-look')
    expect(within(lookB).getByTestId('style-closet-piece-top')).toHaveAttribute(
      'data-item-id',
      'b-top'
    )
    view.unmount()

    // 2. Two overlapping reads for the same member: newer finishes first, older must not overwrite
    api.scope = OWNER_A
    const older = deferred<ClosetInventoryItem[]>()
    const newer = deferred<ClosetInventoryItem[]>()
    api.garments
      .mockReset()
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise)

    await openPanel(OWNER_A, OWNER_A)
    await waitFor(() => expect(api.garments).toHaveBeenCalledTimes(1))
    await act(async () => {
      await getI18n().changeLanguage('en-CA')
    })
    await waitFor(() => expect(api.garments).toHaveBeenCalledTimes(2))

    const freshCloset = [
      piece('fresh-top', 'top', { colorFamily: 'green' }),
      piece('fresh-bottom', 'bottom', { colorFamily: 'black' }),
      piece('fresh-boots', 'shoes', { subtype: 'ankle-boots' }),
    ]
    await act(async () => {
      newer.resolve(freshCloset)
      await newer.promise
    })
    await act(async () => {
      older.resolve(baseCloset())
      await older.promise
    })

    submitRequest('dinner')
    const freshLook = await screen.findByTestId('style-closet-look')
    expect(within(freshLook).getByTestId('style-closet-piece-top')).toHaveAttribute(
      'data-item-id',
      'fresh-top'
    )
  })

  it('hides the English text box and renders controls directly in non-English locales', async () => {
    await getI18n().changeLanguage('es-419')
    await openPanel()

    expect(screen.queryByTestId('style-closet-text')).toBeNull()
    expect(screen.getByTestId('style-closet-controls')).toBeInTheDocument()
    expect(screen.getByTestId('style-closet-submit')).toBeInTheDocument()
  })
})

describe('CC-9.1 web StyleClosetPanel controls', () => {
  const lookIds = (look: HTMLElement) =>
    within(look)
      .getAllByTestId(/^style-closet-piece-/)
      .map((row) => row.getAttribute('data-item-id'))
  const twoTops = () => [
    ...baseCloset(),
    piece('g-top-2', 'top', { colorFamily: 'blue' }),
  ]

  it('swaps a piece, saves the swapped look, undoes the save and opens a new save', async () => {
    api.garments.mockResolvedValue(twoTops())
    await openPanel()
    submitRequest('use my black jacket, no heels')
    const [look] = await screen.findAllByTestId('style-closet-look')
    const before = lookIds(look!)
    const swap = within(look!).getByTestId('style-closet-swap-top')
    fireEvent.click(swap)
    expect(swap).toHaveAttribute('aria-expanded', 'true')
    const next = before.includes('g-top') ? 'g-top-2' : 'g-top'
    fireEvent.click(screen.getByTestId(`style-closet-option-${next}`))
    expect(swap).toHaveFocus()
    // The other look already had this combination, so only the swapped one stays.
    expect(screen.getAllByTestId('style-closet-look')).toHaveLength(1)
    const swapped = screen.getByTestId('style-closet-look')
    expect(lookIds(swapped)).toContain(next)

    fireEvent.click(within(swapped).getByTestId('style-closet-save'))
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1))
    const [payload] = api.create.mock.calls[0]!
    expect(payload.composition.map(({ itemId }) => itemId)).toContain(next)

    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(api.remove).toHaveBeenCalledTimes(1))
    expect(api.remove.mock.calls[0]![0]).toBe('saved-1')
    await waitFor(() => expect(api.notify).toHaveBeenCalledTimes(2))

    fireEvent.click(within(swapped).getByTestId('style-closet-save'))
    fireEvent.click(await screen.findByRole('button', { name: 'View' }))
    expect(api.push).toHaveBeenCalledWith(expect.stringContaining('saved-1'))
  })

  it('keeps edits when the same text is asked again, and drops them for new text', async () => {
    await openPanel()
    submitRequest('use my black jacket, no heels')
    await screen.findByTestId('style-closet-look')
    fireEvent.click(screen.getByTestId('style-closet-include-term'))
    expect(screen.queryByTestId('style-closet-include-term')).toBeNull()
    expect(screen.getByTestId('style-closet-include-add')).toHaveFocus()

    fireEvent.click(screen.getByTestId('style-closet-submit'))
    expect(screen.queryByTestId('style-closet-include-term')).toBeNull()
    submitRequest('use my black jacket')
    expect(screen.getByTestId('style-closet-include-term')).toBeInTheDocument()
  })

  it('edits every control and applies it to the looks', async () => {
    await openPanel()
    submitRequest('')
    await screen.findAllByTestId('style-closet-look')
    const pick = (id: string, value: string) =>
      fireEvent.change(screen.getByTestId(id), { target: { value } })
    pick('style-closet-occasion', 'work')
    expect(screen.getByRole('heading', { name: 'Work' })).toBeInTheDocument()
    pick('style-closet-occasion', 'any')
    pick('style-closet-period', 'evening')
    expect(screen.getByTestId('style-closet-period')).toHaveValue('evening')
    pick('style-closet-period', 'any')
    const day = screen.getByTestId<HTMLSelectElement>('style-closet-day')
    pick('style-closet-day', day.options[2]!.value)
    expect(day).toHaveValue(day.options[2]!.value)
    pick('style-closet-weather', 'mild-dry')
    expect(screen.getByTestId('style-closet-weather-used')).toHaveTextContent(/mild/i)
    pick('style-closet-exclude-add', 'boots//')
    expect(screen.getByTestId('style-closet-exclude-term')).toHaveTextContent('boots')
    for (const look of screen.queryAllByTestId('style-closet-look'))
      expect(lookIds(look)).not.toContain('g-boots')
  })

  it('returns focus to the results after an answer', async () => {
    await openPanel()
    submitRequest('use my black jacket, no jackets')
    fireEvent.click(
      within(await screen.findByTestId('style-closet-issue-contradiction')).getByTestId(
        'style-closet-drop-exclude'
      )
    )
    expect(await screen.findAllByTestId('style-closet-look')).not.toHaveLength(0)
    expect(
      screen.getByRole('heading', { name: 'Style my closet', level: 3 })
    ).toHaveFocus()
  })

  it('lets a held-out piece back in, for that exclusion only', async () => {
    api.garments.mockResolvedValue(baseCloset().filter(({ id }) => id !== 'g-boots'))
    await openPanel()
    submitRequest('no heels')
    expect(await screen.findByTestId('style-closet-missing')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('style-closet-clear-g-heels-untagged'))
    const [look] = await screen.findAllByTestId('style-closet-look')
    expect(lookIds(look!)).toContain('g-heels-untagged')
    expect(screen.queryByTestId('style-closet-notice-held-out')).toBeNull()
  })

  it('names the exclusion that empties a needed slot and offers to drop it', async () => {
    await openPanel()
    submitRequest('no shoes')
    const notice = await screen.findByTestId('style-closet-notice-slot-excluded')
    fireEvent.click(within(notice).getByTestId('style-closet-drop-exclude'))
    expect(await screen.findAllByTestId('style-closet-save')).not.toHaveLength(0)
  })

  it('offers a retry when the closet cannot load', async () => {
    api.garments.mockReset().mockRejectedValueOnce(new Error('offline'))
    api.garments.mockResolvedValue(baseCloset())
    await openPanel()
    expect(await screen.findByTestId('style-closet-load-failed')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    submitRequest('')
    expect(await screen.findAllByTestId('style-closet-look')).not.toHaveLength(0)
  })

  it('fills the text from an example and shows a placeholder for a broken photo', async () => {
    await openPanel()
    fireEvent.click(screen.getByTestId('style-closet-example-0'))
    expect(screen.getByTestId('style-closet-text')).toHaveFocus()
    expect(screen.getByTestId('style-closet-text')).toHaveValue(
      'Dinner outside, use my black jacket, no heels'
    )
    fireEvent.click(screen.getByTestId('style-closet-submit'))
    const look = await screen.findByTestId('style-closet-look')
    const jacket = within(look).getByTestId('style-closet-piece-outerwear')
    fireEvent.error(jacket.querySelector('img')!)
    expect(
      within(jacket).getByTestId('style-closet-photo-placeholder')
    ).toBeInTheDocument()
  })

  it('reports a failed save and starts a new attempt after a conflict', async () => {
    api.create
      .mockReset()
      .mockRejectedValueOnce(
        new SavedLookRequestError('conflict', 409, 'SAVED_LOOK_ALREADY_REMOVED')
      )
      .mockResolvedValue({ id: 'saved-2', revision: 0 })
    await openPanel()
    submitRequest('use my black jacket, no heels')
    const look = await screen.findByTestId('style-closet-look')
    fireEvent.click(within(look).getByTestId('style-closet-save'))
    fireEvent.click((await screen.findAllByRole('button', { name: 'Retry' }))[0]!)
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(2))
    const keys = api.create.mock.calls.map(([, options]) => options?.idempotencyKey)
    expect(keys[0]).not.toBe(keys[1])
  })

  it('does not save a look that was swapped away during the check', async () => {
    api.garments.mockResolvedValueOnce(twoTops())
    const recheck = deferred<ClosetInventoryItem[]>()
    api.garments.mockReturnValueOnce(recheck.promise)
    await openPanel()
    submitRequest('use my black jacket, no heels')
    const [look] = await screen.findAllByTestId('style-closet-look')
    const next = lookIds(look!).includes('g-top') ? 'g-top-2' : 'g-top'
    fireEvent.click(within(look!).getByTestId('style-closet-save'))
    await waitFor(() => expect(api.garments).toHaveBeenCalledTimes(2))
    fireEvent.click(within(look!).getByTestId('style-closet-swap-top'))
    fireEvent.click(within(look!).getByTestId(`style-closet-option-${next}`))
    await act(async () => {
      recheck.resolve(twoTops())
      await recheck.promise
    })
    expect(api.create).not.toHaveBeenCalled()
  })

  /** Opens a two-look closet and answers how to swap the first card between its two tops. */
  async function openSwappable() {
    await openPanel()
    submitRequest('use my black jacket, no heels')
    const [look] = await screen.findAllByTestId('style-closet-look')
    const first = lookIds(look!).includes('g-top') ? 'g-top' : 'g-top-2'
    const card = within(look!)
    return {
      card,
      first,
      second: first === 'g-top' ? 'g-top-2' : 'g-top',
      swapTo: (id: string) => {
        fireEvent.click(card.getByTestId('style-closet-swap-top'))
        fireEvent.click(card.getByTestId(`style-closet-option-${id}`))
      },
    }
  }
  const sentKeys = () =>
    api.create.mock.calls.map(([, options]) => options?.idempotencyKey)

  it('does not save during a swap away and back, which hides the answer', async () => {
    const recheck = deferred<ClosetInventoryItem[]>()
    api.garments.mockResolvedValueOnce(twoTops()).mockReturnValueOnce(recheck.promise)
    const { card, first, second, swapTo } = await openSwappable()
    fireEvent.click(card.getByTestId('style-closet-save'))
    await waitFor(() => expect(api.garments).toHaveBeenCalledTimes(2))
    swapTo(second)
    swapTo(first)
    await act(async () => {
      recheck.resolve(twoTops())
      await recheck.promise
    })
    expect(api.create).not.toHaveBeenCalled()
  })

  it('retries a look with its first key after another look was saved', async () => {
    api.garments.mockResolvedValue(twoTops())
    api.create.mockRejectedValueOnce(new Error('answer lost'))
    const { card, first, second, swapTo } = await openSwappable()
    fireEvent.click(card.getByTestId('style-closet-save'))
    await screen.findAllByRole('button', { name: 'Retry' })
    swapTo(second)
    fireEvent.click(card.getByTestId('style-closet-save'))
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(2))
    await screen.findByRole('button', { name: 'Undo' })
    swapTo(first)
    fireEvent.click(card.getByTestId('style-closet-save'))
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(3))
    const [a, b, again] = sentKeys()
    expect(again).toBe(a)
    expect(b).not.toBe(a)
  })

  it('keeps a newer save when an older Undo finishes late', async () => {
    api.garments.mockResolvedValue(twoTops())
    api.create.mockResolvedValueOnce({ id: 'saved-1', revision: 0 })
    api.create.mockResolvedValueOnce({ id: 'saved-2', revision: 0 })
    const removal = deferred<void>()
    api.remove.mockReturnValueOnce(removal.promise)
    const { card, second, swapTo } = await openSwappable()
    fireEvent.click(card.getByTestId('style-closet-save'))
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(api.remove).toHaveBeenCalledTimes(1))
    swapTo(second)
    fireEvent.click(card.getByTestId('style-closet-save'))
    const view = await screen.findByRole('button', { name: 'View' })
    await act(async () => {
      removal.resolve()
      await removal.promise
    })
    fireEvent.click(view)
    expect(api.push).toHaveBeenCalledWith(expect.stringContaining('saved-2'))
  })
})
