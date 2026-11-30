// Learning path Step 99: Make weekly Plan easier to use.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-99-make-weekly-plan-easier-to-use
// Learning path Step 90: Trips.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-90-trips
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-91-packing-list
import {
  TRIPS_PATH,
  savedLookListResponseSchema,
  tripPackingResponseSchema,
  updateTripPackingInputSchema,
  type SavedLocation,
  type SavedLookContract,
  type TripDetail,
  type TripPackingItem,
} from '@couture/api-client/contracts/http'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { WEB_ACCESS_TOKEN_STORAGE_KEY } from '../../../lib/wardrobe'
import type * as WebSession from '../../../lib/web-session'
import {
  FIXTURE_ACCESS_TOKEN,
  signInFixtureMember,
} from '../../../test-utils/member-session'
import { useMswHandlers } from '../../../test-utils/msw/runtime'
import { TripsSection } from './trips-section'

const verified = vi.hoisted(() => ({
  owner: null as string | null,
  bearer: null as string | null,
}))

vi.mock('../../../lib/web-session', async (importOriginal) => ({
  ...(await importOriginal<typeof WebSession>()),
  webSessionIdentity: () => verified.owner,
  webSessionVerifiedBearer: () => verified.bearer,
}))

const location: SavedLocation = {
  id: 'saved-city',
  label: 'Madison',
  locationKey: 'madison',
  latitude: 43.07,
  longitude: -89.4,
  timezone: 'America/Chicago',
  city: 'Madison',
  region: 'Wisconsin',
  country: 'US',
  isPrimary: true,
  sortOrder: 0,
  createdAt: '2026-11-20T12:00:00Z',
  updatedAt: '2026-11-20T12:00:00Z',
}
const date = '2027-03-14'
const summary = {
  id: 'madison-weekend',
  destination: { label: location.label, timeZone: location.timezone },
  startDate: date,
  endDate: date,
}
const detail: TripDetail = {
  ...summary,
  days: [{ date, forecast: null, savedLookId: null }],
}
const rainySummary = { ...summary, endDate: '2027-03-15' }
const rainyTrip: TripDetail = {
  ...rainySummary,
  days: [
    { date, forecast: { condition: 'rain', lowC: 7, highC: 14 }, savedLookId: null },
    { date: '2027-03-15', forecast: null, savedLookId: null },
  ],
}
const saved: SavedLookContract = {
  id: 'rain-layers',
  ownerUserId: 'web-member',
  source: 'home_sample',
  lookId: 'office-oxford',
  title: 'Rain layers',
  weather: 'mild-dry',
  anchorGarmentId: null,
  anchorSnapshot: null,
  composition: [
    {
      slotIndex: 0,
      category: 'top',
      kind: 'catalog',
      itemId: 'oxford-shirt',
      label: 'Oxford shirt',
      missing: false,
      imageAccess: null,
    },
  ],
  swaps: {},
  collection: null,
  comfort: null,
  availabilityStatus: 'ready',
  missingGarmentIds: [],
  needsReviewReasons: [],
  revision: 0,
  createdAt: location.createdAt,
  updatedAt: location.updatedAt,
}

beforeEach(() => {
  signInFixtureMember()
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
})

afterEach(() => {
  verified.owner = null
  verified.bearer = null
  window.sessionStorage.removeItem(WEB_ACCESS_TOKEN_STORAGE_KEY)
})

it('[7.34-WEB] retries a failed checklist read and shows how to fill an empty list', async () => {
  let reads = 0
  useMswHandlers(
    http.get(`*${TRIPS_PATH}`, () => HttpResponse.json({ data: [summary] })),
    http.get(`*${TRIPS_PATH}/${summary.id}`, () => HttpResponse.json({ data: detail })),
    http.get(`*${TRIPS_PATH}/${summary.id}/packing`, () => {
      reads += 1
      if (reads === 1) return HttpResponse.json({}, { status: 502 })
      return HttpResponse.json(tripPackingResponseSchema.parse({ data: { items: [] } }))
    })
  )
  const user = userEvent.setup()
  render(<TripsSection />)
  await user.click(await screen.findByRole('button', { name: location.label }))
  await user.click(await screen.findByRole('button', { name: 'Packing list' }))

  const checklist = within(await screen.findByTestId('trip-packing'))
  expect(await checklist.findByRole('alert')).toBeVisible()
  await user.click(checklist.getByRole('button', { name: 'Try again' }))
  expect(await checklist.findByText(/choose.*look/i)).toBeVisible()
  expect(checklist.queryByRole('checkbox')).toBeNull()
  expect(reads).toBe(2)

  await user.click(screen.getByRole('button', { name: 'Back to trip' }))
  expect(await screen.findByTestId(`trip-date-${date}`)).toBeVisible()
})

it('[7.34-WEB] presents confirmed checks through a refused save and a revision conflict', async () => {
  const top: TripPackingItem = {
    kind: 'garment',
    itemId: 'owned-linen-shirt',
    category: 'top',
    label: 'Linen shirt',
    checked: false,
    revision: 0,
  }
  const other: TripPackingItem = { ...top, itemId: 'unlabeled-top', label: null }
  const shoes: TripPackingItem = {
    ...top,
    kind: 'catalog',
    itemId: 'sample:g:loafers',
    category: 'shoes',
    label: null,
  }
  let current = top
  let releaseFirstWrite!: () => void
  const firstWrite = new Promise<void>((resolve) => {
    releaseFirstWrite = resolve
  })
  const read = vi.fn()
  const write = vi.fn()
  const path = `*${TRIPS_PATH}/${summary.id}/packing`
  const response = () =>
    HttpResponse.json(
      tripPackingResponseSchema.parse({ data: { items: [current, other, shoes] } })
    )
  useMswHandlers(
    http.get(`*${TRIPS_PATH}`, () => HttpResponse.json({ data: [summary] })),
    http.get(`*${TRIPS_PATH}/${summary.id}`, () => HttpResponse.json({ data: detail })),
    http.get(path, () => {
      read()
      return response()
    }),
    http.put(path, async ({ request }) => {
      write(await request.json())
      if (write.mock.calls.length === 1) {
        await firstWrite
        return HttpResponse.json({}, { status: 502 })
      }
      if (write.mock.calls.length === 2) {
        current = { ...top, checked: true, revision: 1 }
        return HttpResponse.json({}, { status: 409 })
      }
      current = { ...top, checked: false, revision: 2 }
      return response()
    })
  )
  const user = userEvent.setup()
  render(<TripsSection />)
  await user.click(await screen.findByRole('button', { name: location.label }))
  await user.click(await screen.findByRole('button', { name: 'Packing list' }))
  const closet = within(await screen.findByRole('group', { name: 'From your closet' }))
  const catalog = within(screen.getByRole('group', { name: 'Catalog suggestion' }))
  const shirt = closet.getByRole('checkbox', { name: 'Linen shirt' })
  expect(closet.getByRole('checkbox', { name: 'Top' })).toBeVisible()
  expect(catalog.getByRole('checkbox', { name: /loafer/i })).toBeVisible()
  expect(shirt).not.toBeChecked()

  try {
    await user.click(shirt)
    expect(await screen.findByText('Saving packing list…')).toBeVisible()
    expect(shirt).toHaveAttribute('aria-disabled', 'true')
    expect(fireEvent.click(shirt)).toBe(false)
  } finally {
    releaseFirstWrite()
  }
  expect(await screen.findByText('Could not save your check. Try again.')).toBeVisible()
  expect(shirt).not.toBeChecked()
  expect(write).toHaveBeenCalledOnce()

  await user.click(shirt)
  expect(
    await screen.findByText('This item changed. Check your packing list and try again.')
  ).toBeVisible()
  expect(shirt).toBeChecked()
  expect(read).toHaveBeenCalledTimes(2)

  await user.click(shirt)
  expect(await screen.findByText('Packing list saved.')).toBeVisible()
  expect(shirt).not.toBeChecked()
  const target = { kind: top.kind, itemId: top.itemId }
  expect(write.mock.calls).toEqual([
    [{ ...target, checked: true, revision: 0 }],
    [{ ...target, checked: true, revision: 0 }],
    [{ ...target, checked: false, revision: 1 }],
  ])
})

it('[7.34-WEB] shows an accepted check after Back and reopen during the save', async () => {
  let item: TripPackingItem = {
    kind: 'garment',
    itemId: 'owned-linen-shirt',
    category: 'top',
    label: 'Linen shirt',
    checked: false,
    revision: 0,
  }
  let releaseWrite!: () => void
  const heldWrite = new Promise<void>((resolve) => {
    releaseWrite = resolve
  })
  const read = vi.fn()
  const write = vi.fn()
  const path = `*${TRIPS_PATH}/${summary.id}/packing`
  const response = () => HttpResponse.json({ data: { items: [item] } })
  useMswHandlers(
    http.get(`*${TRIPS_PATH}`, () => HttpResponse.json({ data: [summary] })),
    http.get(`*${TRIPS_PATH}/${summary.id}`, () => HttpResponse.json({ data: detail })),
    http.get(path, () => {
      read()
      return response()
    }),
    http.put(path, async ({ request }) => {
      const input = updateTripPackingInputSchema.parse(await request.json())
      write(input)
      if (write.mock.calls.length === 1) await heldWrite
      item = { ...item, checked: input.checked, revision: item.revision + 1 }
      return response()
    })
  )

  const user = userEvent.setup()
  render(<TripsSection />)
  await user.click(await screen.findByRole('button', { name: location.label }))
  await user.click(await screen.findByRole('button', { name: 'Packing list' }))
  const shirt = () => screen.findByRole('checkbox', { name: 'Linen shirt' })
  expect(await shirt()).not.toBeChecked()
  try {
    await user.click(await shirt())
    await waitFor(() => expect(write).toHaveBeenCalledOnce())
    expect(await screen.findByText('Saving packing list…')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Back to trip' }))
    await user.click(screen.getByRole('button', { name: 'Packing list' }))

    expect(screen.queryByRole('checkbox', { name: 'Linen shirt' })).toBeNull()
    expect(read).toHaveBeenCalledOnce()
    expect(screen.queryByText('Packing list saved.')).toBeNull()
  } finally {
    releaseWrite()
  }

  expect(await shirt()).toBeChecked()
  expect(read).toHaveBeenCalledTimes(2)
  await user.click(await shirt())
  await waitFor(() => expect(write).toHaveBeenCalledTimes(2))
  expect(write.mock.calls[1]).toEqual([
    { kind: item.kind, itemId: item.itemId, checked: false, revision: 1 },
  ])
  expect(await screen.findByText('Packing list saved.')).toBeVisible()
  expect(await shirt()).not.toBeChecked()
})

it('[7.33-WEB] validates the inclusive span in the form and creates a one-day trip', async () => {
  const create = vi.fn()
  useMswHandlers(
    http.get(`*${TRIPS_PATH}`, () => HttpResponse.json({ data: [] })),
    http.get('*/api/v1/locations', () => HttpResponse.json({ data: [location] })),
    http.post(`*${TRIPS_PATH}`, async ({ request }) => {
      create(await request.json())
      expect(request.headers.get('authorization')).toBe(`Bearer ${FIXTURE_ACCESS_TOKEN}`)
      return HttpResponse.json({ data: detail }, { status: 201 })
    })
  )
  const user = userEvent.setup()
  render(<TripsSection />)
  await user.click(await screen.findByTestId('trips-new'))
  expect(await screen.findByLabelText('Destination')).toHaveValue(location.id)
  fireEvent.change(screen.getByLabelText('Start date'), { target: { value: date } })
  fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2027-03-28' } })
  await user.click(screen.getByTestId('trip-create'))
  expect(await screen.findByRole('alert')).toHaveTextContent(/14/)
  expect(create).not.toHaveBeenCalled()

  fireEvent.change(screen.getByLabelText('End date'), { target: { value: date } })
  await user.click(screen.getByTestId('trip-create'))
  const day = within(await screen.findByTestId(`trip-date-${date}`))
  expect(day.getByText('Forecast unavailable')).toBeVisible()
  expect(create).toHaveBeenCalledExactlyOnceWith({
    locationId: location.id,
    startDate: date,
    endDate: date,
  })
})

it('[7.33-PRIVATE] clears prior details while focus rechecks a member whose access has been revoked', async () => {
  let reads = 0
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  useMswHandlers(
    http.get(`*${TRIPS_PATH}`, async () => {
      if (++reads === 1) return HttpResponse.json({ data: [summary] })
      await pending
      return HttpResponse.json(
        { message: 'Premium subscription required.' },
        { status: 403 }
      )
    }),
    http.get(`*${TRIPS_PATH}/${summary.id}`, () => HttpResponse.json({ data: detail }))
  )
  const user = userEvent.setup()
  render(<TripsSection />)
  await user.click(await screen.findByRole('button', { name: location.label }))
  expect(await screen.findByTestId(`trip-date-${date}`)).toBeVisible()
  try {
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(screen.queryByTestId('trips-section')).toBeNull()
    await waitFor(() => expect(reads).toBe(2))
  } finally {
    release()
  }
  await act(() => pending)
  expect(screen.queryByText(location.label)).toBeNull()
  expect(screen.queryByTestId('trips-new')).toBeNull()
})

it('[STEP-99] handles Trips fragments and preserves Plan focus across a same-fragment refresh', async () => {
  const originalUrl = window.location.href
  const originalHistoryState: unknown = window.history.state
  const scrollProperty = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    'scrollIntoView'
  )
  const scroll = vi.fn()
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: scroll,
  })
  function replaceFragment(hash: string) {
    const url = new URL(originalUrl)
    url.hash = hash
    window.history.replaceState(originalHistoryState, '', url)
  }
  function navigateTo(hash: string) {
    replaceFragment(hash)
    act(() => {
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
  }

  try {
    replaceFragment('#trips-heading')
    useMswHandlers(http.get(`*${TRIPS_PATH}`, () => HttpResponse.json({ data: [] })))
    render(
      <TripsSection
        renderPlan={(entry) => (
          <>
            {entry}
            <button type="button">Reshuffle</button>
          </>
        )}
      />
    )
    const heading = await screen.findByRole('heading', { name: 'Trips' })
    const entry = screen.getByRole('link', { name: 'Trips' })
    expect(heading).toHaveFocus()
    expect(scroll).toHaveBeenLastCalledWith({ block: 'start' })

    navigateTo('#planner-trips-entry')
    expect(entry).toHaveFocus()
    expect(scroll).toHaveBeenLastCalledWith({ block: 'center' })
    navigateTo('#trips-heading')
    expect(heading).toHaveFocus()

    const reshuffle = screen.getByRole('button', { name: 'Reshuffle' })
    reshuffle.focus()
    scroll.mockClear()
    navigateTo('#trips-heading')
    expect(reshuffle).toHaveFocus()
    expect(scroll).not.toHaveBeenCalled()
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(screen.queryByRole('heading', { name: 'Trips' })).toBeNull()
    await screen.findByRole('heading', { name: 'Trips' })
    expect(reshuffle).toHaveFocus()
    expect(scroll).not.toHaveBeenCalled()

    navigateTo('')
    expect(screen.getByRole('link', { name: 'Trips' })).toHaveFocus()
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'center' })
  } finally {
    window.history.replaceState(originalHistoryState, '', originalUrl)
    if (scrollProperty)
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', scrollProperty)
    else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
  }
})

it('[7.33-WEB] retries a failed draft city read and links to location setup when the list is empty', async () => {
  let locationReads = 0
  useMswHandlers(
    http.get('*/api/v1/locations', () => {
      locationReads += 1
      return locationReads === 1
        ? HttpResponse.json({}, { status: 502 })
        : HttpResponse.json({ data: [] })
    })
  )
  const user = userEvent.setup()
  render(<TripsSection />)
  await user.click(await screen.findByTestId('trips-new'))
  await user.click(await screen.findByRole('button', { name: 'Try again' }))
  const link = await screen.findByRole('link', { name: 'Add a destination' })
  const address = new URL(link.getAttribute('href') ?? '', window.location.origin)
  expect(address.pathname).toBe('/settings/places')
  expect(address.searchParams.get('addLocation')).toBe('1')
  expect(address.searchParams.get('returnTo')).toBe('/looks?segment=plan')
  expect(locationReads).toBe(2)
  await user.click(screen.getByRole('button', { name: 'Back to trips' }))
  expect(await screen.findByTestId('trips-new')).toBeVisible()
})

it('[7.33-WEB] reads and extends the picker, changes one day, and returns to the trip list', async () => {
  const second = { ...saved, id: 'night-look', title: 'Night layers' }
  useMswHandlers(
    http.get(`*${TRIPS_PATH}`, () => HttpResponse.json({ data: [rainySummary] })),
    http.get(`*${TRIPS_PATH}/${summary.id}`, () =>
      HttpResponse.json({ data: rainyTrip })
    ),
    http.get('*/api/v1/wardrobe/saved-looks', ({ request }) => {
      const offset = Number(new URL(request.url).searchParams.get('offset'))
      return HttpResponse.json(
        savedLookListResponseSchema.parse({
          data: [offset === 0 ? saved : second],
          offset,
          total: 2,
          limit: 24,
        })
      )
    }),
    http.put(`*${TRIPS_PATH}/${summary.id}/days`, async ({ request }) => {
      expect(await request.json()).toEqual({ date, savedLookId: second.id })
      return HttpResponse.json({
        data: {
          ...rainyTrip,
          days: rainyTrip.days.map((itineraryDay) =>
            itineraryDay.date === date
              ? {
                  ...itineraryDay,
                  savedLookId: second.id,
                  savedLook: { title: second.title, lookId: second.lookId },
                }
              : itineraryDay
          ),
        },
      })
    })
  )
  const user = userEvent.setup()
  render(<TripsSection />)
  await user.click(await screen.findByRole('button', { name: location.label }))
  const day = within(await screen.findByTestId(`trip-date-${date}`))
  expect(day.getByText(/rain/i)).toBeVisible()
  const choose = day.getByTestId(`trip-choose-look-${date}`)
  await user.click(choose)
  expect(await day.findByTestId(`trip-look-${saved.id}`)).toBeVisible()
  await user.click(day.getByRole('button', { name: 'More looks' }))
  const secondOption = await day.findByTestId(`trip-look-${second.id}`)
  await user.click(secondOption)
  expect(await day.findByText(second.title)).toBeVisible()
  await user.click(day.getByRole('button', { name: 'Change look' }))
  expect(await day.findByTestId(`trip-look-${saved.id}`)).toBeVisible()
  await user.click(day.getByRole('button', { name: 'Cancel' }))
  expect(day.queryByTestId(`trip-look-${saved.id}`)).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Back to trips' }))
  expect(await screen.findByRole('button', { name: location.label })).toBeVisible()
})

it('[7.33-PRIVATE] clears an open web trip when the saved-look request is refused', async () => {
  useMswHandlers(
    http.get(`*${TRIPS_PATH}`, () => HttpResponse.json({ data: [summary] })),
    http.get(`*${TRIPS_PATH}/${summary.id}`, () => HttpResponse.json({ data: detail })),
    http.get('*/api/v1/wardrobe/saved-looks', () =>
      HttpResponse.json(
        { message: 'Guardian consent required before continuing' },
        { status: 403 }
      )
    )
  )
  const user = userEvent.setup()
  render(<TripsSection />)
  await user.click(await screen.findByRole('button', { name: location.label }))
  await user.click(await screen.findByTestId(`trip-choose-look-${date}`))
  await waitFor(() => expect(screen.queryByTestId('trips-section')).toBeNull())
})

it('[7.33-PRIVATE] sends only the verified bearer for a verified principal', async () => {
  verified.owner = 'verified-owner'
  verified.bearer = 'verified-bearer'
  const reads = vi.fn()
  useMswHandlers(
    http.get(`*${TRIPS_PATH}`, ({ request }) => {
      reads(request.headers.get('authorization'))
      return HttpResponse.json({ data: [summary] })
    })
  )
  render(<TripsSection />)
  expect(await screen.findByRole('button', { name: location.label })).toBeVisible()
  expect(reads).toHaveBeenCalledExactlyOnceWith('Bearer verified-bearer')
  act(() => {
    verified.bearer = null
    window.dispatchEvent(new StorageEvent('storage'))
  })
  expect(screen.queryByRole('button', { name: location.label })).toBeNull()
})

it('suppresses hidden and signed-out reads, then offers retry on a transient failure', async () => {
  let visibility: DocumentVisibilityState = 'hidden'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
  const reads = vi.fn().mockReturnValueOnce(502).mockReturnValue(200)
  useMswHandlers(
    http.get(`*${TRIPS_PATH}`, () => {
      const status = reads() as number
      return HttpResponse.json({ data: [] }, { status })
    })
  )
  const user = userEvent.setup()
  const first = render(<TripsSection />)
  expect(screen.queryByTestId('trips-section')).toBeNull()
  expect(reads).not.toHaveBeenCalled()
  act(() => {
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await user.click(await screen.findByRole('button', { name: 'Try again' }))
  expect(await screen.findByTestId('trips-new')).toBeVisible()
  expect(reads).toHaveBeenCalledTimes(2)
  first.unmount()
  window.sessionStorage.removeItem(WEB_ACCESS_TOKEN_STORAGE_KEY)
  render(<TripsSection />)
  expect(screen.queryByTestId('trips-section')).toBeNull()
  expect(reads).toHaveBeenCalledTimes(2)
})

it('[7.33-PRIVATE] hides a draft during focus reauthorization and restores it after approval', async () => {
  const nextDate = '2027-03-15'
  let checks = 0
  let release!: () => void
  const recheck = new Promise<void>((resolve) => {
    release = resolve
  })
  useMswHandlers(
    http.get(`*${TRIPS_PATH}`, async () => {
      checks += 1
      if (checks === 3) await recheck
      return HttpResponse.json({ data: [] })
    }),
    http.get('*/api/v1/locations', () => HttpResponse.json({ data: [location] }))
  )
  const user = userEvent.setup()
  render(<TripsSection />)
  await user.click(await screen.findByTestId('trips-new'))
  const start = await screen.findByLabelText('Start date')
  fireEvent.change(start, { target: { value: date } })
  fireEvent.change(screen.getByLabelText('End date'), { target: { value: nextDate } })
  try {
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    await waitFor(() => expect(checks).toBe(3))
    expect(screen.queryByLabelText('Start date')).toBeNull()
    expect(screen.queryByText(location.label)).toBeNull()
  } finally {
    release()
  }
  expect(await screen.findByLabelText('Start date')).toHaveValue(date)
  expect(screen.getByLabelText('End date')).toHaveValue(nextDate)
  expect(screen.getByLabelText('Destination')).toHaveValue(location.id)
})
