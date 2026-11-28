// Learning path Step 90: Trips.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-90-trips
import {
  TRIPS_PATH,
  type SavedLocation,
  type TripDetail,
} from '@couture/api-client/contracts/http'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { WEB_ACCESS_TOKEN_STORAGE_KEY } from '../../../lib/wardrobe'
import {
  FIXTURE_ACCESS_TOKEN,
  signInFixtureMember,
} from '../../../test-utils/member-session'
import { useMswHandlers } from '../../../test-utils/msw/runtime'
import { TripsSection } from './trips-section'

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

beforeEach(() => {
  signInFixtureMember()
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
})

afterEach(() => window.sessionStorage.removeItem(WEB_ACCESS_TOKEN_STORAGE_KEY))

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
