// Learning path Step 90: Trips.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-90-trips
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-91-packing-list
import {
  TRIPS_PATH,
  tripPackingResponseSchema,
  type SavedLocation,
  type TripDetail,
  type TripPackingItem,
} from '@couture/api-client/contracts/http'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { AppState, type AppStateStatus } from 'react-native'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import i18n, { initI18n } from '@/src/lib/i18n'
import {
  setMobileAccessTokenResolver,
  setMobileApplicationUserId,
} from '@/src/lib/mobile-auth'
import { screenFocus } from '@/src/test-utils/focus-effect'
import { server } from '@/src/test-utils/msw/server'
import { AppThemeProvider } from '@/src/theme/theme-context'
import { TripsSection } from './trips-section'

const router = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('expo-router', async () => ({
  router,
  useFocusEffect: (await import('../../test-utils/focus-effect.js')).useFocusEffect,
}))

const city: SavedLocation = {
  id: 'trip-city',
  label: 'Seattle',
  locationKey: 'seattle',
  latitude: 47.61,
  longitude: -122.33,
  timezone: 'America/Los_Angeles',
  city: 'Seattle',
  region: 'Washington',
  country: 'US',
  isPrimary: true,
  sortOrder: 0,
  createdAt: '2026-11-20T12:00:00Z',
  updatedAt: '2026-11-20T12:00:00Z',
}
const otherCity = {
  ...city,
  id: 'trip-spokane',
  label: 'Spokane',
  isPrimary: false,
  sortOrder: 1,
}
const date = '2027-03-14'
const summary = {
  id: 'spokane-trip',
  destination: { label: otherCity.label, timeZone: otherCity.timezone },
  startDate: date,
  endDate: date,
}
const detail: TripDetail = {
  ...summary,
  days: [{ date, forecast: null, savedLookId: 'previous-look' }],
}

let token: string | undefined
let restoreToken: (() => void) | undefined

beforeAll(async () => {
  process.env.EXPO_PUBLIC_API_BASE_URL = window.location.origin
  await initI18n()
})

beforeEach(async () => {
  await i18n.changeLanguage('en-US')
  token = 'trip-member-token'
  restoreToken = setMobileAccessTokenResolver(() => token)
  setMobileApplicationUserId('trip-member')
})

afterEach(() => {
  restoreToken?.()
  setMobileApplicationUserId(null)
  screenFocus.reset()
  vi.clearAllMocks()
})

function renderTrips() {
  return render(
    <AppThemeProvider>
      <TripsSection />
    </AppThemeProvider>
  )
}

it('[P1] [7.34-NATIVE] keeps a check through Back during a save and across devices', async () => {
  const path = `*${TRIPS_PATH}/${summary.id}/packing`
  const top: TripPackingItem = {
    kind: 'garment',
    itemId: 'linen-shirt-owned',
    category: 'top',
    label: 'Linen shirt',
    checked: false,
    revision: 0,
  }
  const shoes: TripPackingItem = {
    kind: 'catalog',
    itemId: 'sample:g:loafers',
    category: 'shoes',
    label: null,
    checked: false,
    revision: 0,
  }
  const otherTop: TripPackingItem = { ...top, itemId: 'unlabeled-top', label: null }
  let saved = top
  const readRevisions: number[] = []
  let releaseSave!: () => void
  const pendingSave = new Promise<void>((resolve) => {
    releaseSave = resolve
  })
  const write = vi.fn()
  const packing = () =>
    HttpResponse.json(
      tripPackingResponseSchema.parse({ data: { items: [saved, otherTop, shoes] } })
    )
  server.use(
    http.get(`*${TRIPS_PATH}`, () => HttpResponse.json({ data: [summary] })),
    http.get(`*${TRIPS_PATH}/${summary.id}`, () => HttpResponse.json({ data: detail })),
    http.get(path, () => {
      readRevisions.push(saved.revision)
      return packing()
    }),
    http.put(path, async ({ request }) => {
      write(await request.json())
      if (write.mock.calls.length === 1) return HttpResponse.json({}, { status: 502 })
      await pendingSave
      saved = { ...top, checked: true, revision: 1 }
      return packing()
    })
  )

  const openPacking = async () => {
    await userEvent.click(await screen.findByRole('button', { name: otherCity.label }))
    await userEvent.click(await screen.findByRole('button', { name: 'Packing list' }))
    return screen.findByRole('checkbox', { name: 'Linen shirt' })
  }
  const firstDevice = renderTrips()
  const shirt = await openPacking()
  const checklist = within(screen.getByTestId('trip-packing'))
  expect(checklist.getByRole('heading', { name: 'From your closet' })).toBeVisible()
  expect(checklist.getByRole('heading', { name: 'Catalog suggestion' })).toBeVisible()
  expect(checklist.getByRole('checkbox', { name: /^top$/i })).toBeVisible()
  expect(shirt).toHaveAttribute('aria-checked', 'false')
  await userEvent.click(shirt)
  expect(await checklist.findByRole('alert')).toBeVisible()
  expect(checklist.getByRole('checkbox', { name: 'Linen shirt' })).toHaveAttribute(
    'aria-checked',
    'false'
  )

  try {
    await userEvent.click(checklist.getByRole('checkbox', { name: 'Linen shirt' }))
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2))
    expect(await checklist.findByText('Saving packing list…')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Back to trip' }))
    await userEvent.click(screen.getByRole('button', { name: 'Packing list' }))
    expect(await screen.findByText('Loading packing list…')).toBeVisible()
    expect(screen.queryByRole('checkbox', { name: 'Linen shirt' })).toBeNull()
    expect(readRevisions).toEqual([0])
  } finally {
    releaseSave()
  }

  expect(await screen.findByRole('checkbox', { name: 'Linen shirt' })).toHaveAttribute(
    'aria-checked',
    'true'
  )
  expect(readRevisions).toEqual([0, 1])
  const input = { kind: top.kind, itemId: top.itemId, checked: true, revision: 0 }
  expect(write.mock.calls).toEqual([[input], [input]])
  firstDevice.unmount()

  renderTrips()
  expect(await openPacking()).toHaveAttribute('aria-checked', 'true')
  expect(screen.getByRole('checkbox', { name: /loafer/i })).toHaveAttribute(
    'aria-checked',
    'false'
  )
  expect(readRevisions).toEqual([0, 1, 1])
})

it('[7.34-NATIVE] retries opening the checklist and removes the item after a conflict', async () => {
  const path = `*${TRIPS_PATH}/${summary.id}/packing`
  const item: TripPackingItem = {
    kind: 'garment',
    itemId: 'owned-linen-shirt',
    category: 'top',
    label: 'Linen shirt',
    checked: false,
    revision: 0,
  }
  let reads = 0
  const write = vi.fn()
  server.use(
    http.get(`*${TRIPS_PATH}`, () => HttpResponse.json({ data: [summary] })),
    http.get(`*${TRIPS_PATH}/${summary.id}`, () => HttpResponse.json({ data: detail })),
    http.get(path, () => {
      reads += 1
      if (reads === 1) return HttpResponse.json({}, { status: 502 })
      return HttpResponse.json(
        tripPackingResponseSchema.parse({ data: { items: reads === 2 ? [item] : [] } })
      )
    }),
    http.put(path, async ({ request }) => {
      write(await request.json())
      return HttpResponse.json({}, { status: 409 })
    })
  )
  renderTrips()
  await userEvent.click(await screen.findByRole('button', { name: otherCity.label }))
  await userEvent.click(await screen.findByRole('button', { name: 'Packing list' }))
  const checklist = within(await screen.findByTestId('trip-packing'))
  expect(await checklist.findByText('Could not load your packing list.')).toBeVisible()
  await userEvent.click(checklist.getByRole('button', { name: 'Try again' }))
  await userEvent.click(await checklist.findByRole('checkbox', { name: 'Linen shirt' }))
  expect(
    await checklist.findByText(
      'This item changed. Check your packing list and try again.'
    )
  ).toBeVisible()
  expect(
    checklist.getByText('Choose trip looks to build your packing list.')
  ).toBeVisible()
  expect(checklist.queryByRole('checkbox')).toBeNull()
  expect(reads).toBe(3)
  expect(write).toHaveBeenCalledExactlyOnceWith({
    kind: item.kind,
    itemId: item.itemId,
    checked: true,
    revision: 0,
  })

  await userEvent.click(screen.getByRole('button', { name: 'Back to trip' }))
  expect(screen.getByTestId(`trip-date-${date}`)).toBeVisible()
})

it('[7.33-NATIVE] retries destination loading, validates the range, and drafts a one-day trip', async () => {
  let locationReads = 0
  const create = vi.fn()
  server.use(
    http.get('*/api/v1/locations', () => {
      locationReads += 1
      if (locationReads === 1) return HttpResponse.json({}, { status: 502 })
      return HttpResponse.json({ data: locationReads === 2 ? [] : [city, otherCity] })
    }),
    http.post(`*${TRIPS_PATH}`, async ({ request }) => {
      create(await request.json())
      return HttpResponse.json(
        { data: { ...detail, days: [{ date, forecast: null, savedLookId: null }] } },
        { status: 201 }
      )
    })
  )
  renderTrips()
  await userEvent.click(await screen.findByTestId('trips-new'))
  await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Add a destination' }))
  expect(router.push).toHaveBeenCalledExactlyOnceWith('/locations?guided=1')
  await userEvent.click(screen.getByRole('button', { name: 'Back to trips' }))
  await userEvent.click(await screen.findByTestId('trips-new'))

  await userEvent.click(await screen.findByRole('radio', { name: otherCity.label }))
  fireEvent.change(screen.getByTestId('trip-start-date'), { target: { value: date } })
  fireEvent.change(screen.getByTestId('trip-end-date'), {
    target: { value: '2027-03-28' },
  })
  await userEvent.click(screen.getByTestId('trip-create'))
  expect((await screen.findByRole('alert')).textContent).toMatch(/14/)
  expect(create).not.toHaveBeenCalled()

  fireEvent.change(screen.getByTestId('trip-end-date'), { target: { value: date } })
  await userEvent.click(screen.getByTestId('trip-create'))
  const day = within(await screen.findByTestId(`trip-date-${date}`))
  expect(day.getByText('Forecast unavailable')).toBeVisible()
  expect(create).toHaveBeenCalledExactlyOnceWith({
    locationId: otherCity.id,
    startDate: date,
    endDate: date,
  })
})

it('[7.33-PRIVATE] clears an open native trip when the token disappears before choosing a look', async () => {
  const pickerRequests = vi.fn()
  server.use(
    http.get(`*${TRIPS_PATH}`, () => HttpResponse.json({ data: [summary] })),
    http.get(`*${TRIPS_PATH}/${summary.id}`, () => HttpResponse.json({ data: detail })),
    http.get('*/api/v1/wardrobe/saved-looks', () => {
      pickerRequests()
      return HttpResponse.json({ data: [], total: 0, offset: 0, limit: 24 })
    })
  )
  renderTrips()
  await userEvent.click(await screen.findByRole('button', { name: otherCity.label }))
  const day = within(await screen.findByTestId(`trip-date-${date}`))
  expect(day.getByText('Look saved')).toBeVisible()
  await userEvent.click(day.getByRole('button', { name: 'Change look' }))
  expect(await day.findByText('Save a look in Looks to choose it here.')).toBeVisible()
  await userEvent.click(day.getByRole('button', { name: 'Cancel' }))
  expect(day.getByRole('button', { name: 'Change look' })).toBeVisible()
  token = undefined
  await userEvent.click(day.getByRole('button', { name: 'Change look' }))
  await waitFor(() => expect(screen.queryByTestId('trips-section')).toBeNull())
  expect(pickerRequests).toHaveBeenCalledOnce()
})

it('retries a native trip-list failure and rechecks when the app returns to the foreground', async () => {
  const listeners: ((status: AppStateStatus) => void)[] = []
  vi.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    listeners.push(listener)
    return { remove: vi.fn() } as ReturnType<typeof AppState.addEventListener>
  })
  let listReads = 0
  const paged = {
    ...summary,
    id: 'second-trip',
    destination: { ...summary.destination, label: city.label },
  }
  server.use(
    http.get(`*${TRIPS_PATH}`, ({ request }) => {
      listReads += 1
      const cursor = new URL(request.url).searchParams.get('cursor')
      if (cursor === summary.id) return HttpResponse.json({ data: [paged] })
      if (listReads === 1) return HttpResponse.json({}, { status: 502 })
      if (listReads === 2)
        return HttpResponse.json({ data: [summary], nextCursor: summary.id })
      return HttpResponse.json({}, { status: 403 })
    })
  )
  const first = renderTrips()
  await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  await userEvent.click(await screen.findByRole('button', { name: 'More trips' }))
  expect(await screen.findByRole('button', { name: city.label })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'More trips' })).toBeNull()
  expect(listReads).toBe(3)

  act(() => {
    for (const listener of listeners) listener('background')
  })
  expect(listReads).toBe(3)
  act(() => {
    for (const listener of listeners) listener('active')
  })
  await waitFor(() => expect(listReads).toBe(4))
  expect(screen.queryByTestId('trips-section')).toBeNull()
  first.unmount()
  setMobileApplicationUserId(null)
  renderTrips()
  expect(screen.queryByTestId('trips-section')).toBeNull()
})
