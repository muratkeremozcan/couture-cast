// Story CC-9.1 test owner (TEA): web Style my closet panel behavior, constraints, races, and save.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SAMPLE_WEATHER, type ClosetInventoryItem } from '@couture/utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getI18n } from '../../../i18n'
import type * as SavedLooksModule from '../../../lib/saved-looks'
import type * as SessionModule from '../../../lib/use-web-session'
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
