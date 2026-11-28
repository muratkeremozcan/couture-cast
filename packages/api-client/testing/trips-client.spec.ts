// Learning path Step 90: Trips.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-90-trips
import { expect, it, vi } from 'vitest'
import { createApiClient } from '../src/client'
import type { SavedLookListResponse } from '../src/contracts/http/saved-looks'
import {
  TRIPS_PATH,
  type CreateTripInput,
  type TripDetail,
  type TripSummary,
} from '../src/contracts/http/trips'
import { ResponseError } from '../src/generated'
import { createTripsClient, TripsPlan } from '../src/trips-client'

const summary: TripSummary = {
  id: 'trip-a',
  destination: { label: 'Seattle', timeZone: 'America/Los_Angeles' },
  startDate: '2027-03-13',
  endDate: '2027-03-13',
}
const input: CreateTripInput = {
  locationId: 'seattle',
  startDate: summary.startDate,
  endDate: summary.endDate,
}
const trip: TripDetail = {
  ...summary,
  days: [{ date: summary.startDate, forecast: null, savedLookId: null }],
}
const assigned: TripDetail = {
  ...trip,
  days: [{ date: summary.startDate, forecast: null, savedLookId: 'selected-look' }],
}

function setupPlan() {
  type TripsClient = ReturnType<typeof createTripsClient>
  const trips = {
    list: vi.fn<TripsClient['list']>().mockResolvedValue([summary]),
    read: vi.fn<TripsClient['read']>().mockResolvedValue(trip),
    create: vi.fn<TripsClient['create']>().mockResolvedValue(trip),
    chooseLook: vi.fn<TripsClient['chooseLook']>().mockResolvedValue(assigned),
  }
  const listLocations = vi.fn().mockResolvedValue([])
  const lookPage: SavedLookListResponse = { data: [], limit: 20, offset: 0, total: 0 }
  const listLooks = vi.fn().mockResolvedValue(lookPage)
  const isCurrent = vi.fn(() => true)
  const plan = new TripsPlan(trips, listLocations, listLooks, isCurrent)
  return { trips, plan, listLocations, listLooks, isCurrent }
}

it('[7.33-CONTRACT] forwards the bearer, private cache policy, cancellation, and exact payloads', async () => {
  const origin = 'https://api.synthetic.test'
  const fetchApi = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ data: [summary] }))
    .mockResolvedValueOnce(Response.json({ data: trip }, { status: 201 }))
    .mockResolvedValueOnce(Response.json({ data: trip }))
    .mockResolvedValueOnce(Response.json({ data: assigned }))
    .mockResolvedValueOnce(Response.json({ data: [] }))
  const api = createApiClient(origin, { accessToken: 'member-bearer', fetchApi })
  const resolveApi = vi.fn((_signal: AbortSignal) => Promise.resolve(api))
  const client = createTripsClient(resolveApi)
  const { signal } = new AbortController()

  await expect(client.list(signal)).resolves.toEqual([summary])
  await expect(client.create(input, signal)).resolves.toEqual(trip)
  await expect(client.read(trip.id, signal)).resolves.toEqual(trip)
  await expect(
    client.chooseLook(trip.id, summary.startDate, 'selected-look', signal)
  ).resolves.toEqual(assigned)
  await expect(client.read(trip.id, signal)).rejects.toMatchObject({ name: 'ZodError' })

  const collection = `${origin}${TRIPS_PATH}`
  const detail = `${collection}/${trip.id}`
  expect(
    fetchApi.mock.calls.map(([url, init]) => [url, init?.method, init?.body])
  ).toEqual([
    [collection, 'GET', undefined],
    [collection, 'POST', JSON.stringify(input)],
    [detail, 'GET', undefined],
    [
      `${detail}/days`,
      'PUT',
      JSON.stringify({ date: summary.startDate, savedLookId: 'selected-look' }),
    ],
    [detail, 'GET', undefined],
  ])
  for (const [index, [, init]] of fetchApi.mock.calls.entries()) {
    expect(init?.cache).toBe('no-store')
    expect(init?.signal).toBe(resolveApi.mock.calls[index]?.[0])
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer member-bearer')
  }
})

it('[7.33-SAVE] validates a draft, reuses the trip in the list, and assigns the selected day', async () => {
  const { plan, trips, listLocations, listLooks } = setupPlan()
  const changed = vi.fn()
  const unsubscribe = plan.subscribe(changed)
  await plan.refresh()
  expect(plan.getSnapshot()).toMatchObject({ access: 'ready', trips: [summary] })
  expect(changed).toHaveBeenCalled()
  changed.mockClear()
  unsubscribe()

  await plan.newTrip()
  expect(listLocations).toHaveBeenCalledOnce()
  await plan.createTrip({ ...input, endDate: '2027-03-27' })
  expect(plan.getSnapshot()).toMatchObject({ view: 'create', error: 'dates' })
  expect(trips.create).not.toHaveBeenCalled()

  await plan.createTrip(input)
  expect(trips.create).toHaveBeenCalledWith(input, expect.any(AbortSignal))
  expect(plan.getSnapshot()).toMatchObject({
    view: 'detail',
    trips: [summary],
    detail: trip,
  })
  await plan.openPicker(summary.startDate)
  expect(listLooks).toHaveBeenCalledWith(0, expect.any(AbortSignal))
  expect(plan.getSnapshot().picker?.nextOffset).toBeNull()
  await plan.moreLooks()
  expect(listLooks).toHaveBeenCalledOnce()
  plan.back()
  expect(plan.getSnapshot()).toMatchObject({ view: 'detail', picker: null })
  await plan.openPicker(summary.startDate)
  await plan.chooseLook('selected-look')
  expect(trips.chooseLook).toHaveBeenCalledWith(
    trip.id,
    summary.startDate,
    'selected-look',
    expect.any(AbortSignal)
  )
  expect(plan.getSnapshot()).toMatchObject({
    detail: assigned,
    picker: null,
    saved: true,
  })
  plan.back()
  expect(plan.getSnapshot()).toMatchObject({ view: 'list', detail: null, saved: false })
  expect(changed).not.toHaveBeenCalled()
})

it('[7.33-PRIVATE] clears the private view at recheck and discards a late save after access denial', async () => {
  const { plan, trips } = setupPlan()
  await plan.refresh()
  await plan.openTrip(trip.id)
  await plan.openPicker(summary.startDate)
  let finishWrite!: (value: TripDetail) => void
  trips.chooseLook.mockReturnValueOnce(
    new Promise((resolve) => {
      finishWrite = resolve
    })
  )
  const write = plan.chooseLook('selected-look')
  expect(plan.getSnapshot().busy).toBe(true)
  const writeSignal = trips.chooseLook.mock.calls[0]?.[3]
  trips.list.mockRejectedValueOnce(new ResponseError(new Response(null, { status: 403 })))
  const refresh = plan.refresh()
  expect(writeSignal?.aborted).toBe(true)
  expect(plan.getSnapshot()).toMatchObject({ access: 'loading', trips: [], detail: null })
  await refresh
  finishWrite(assigned)
  await write
  expect(plan.getSnapshot()).toMatchObject({
    access: 'denied',
    trips: [],
    detail: null,
    picker: null,
    busy: false,
    saved: false,
  })
})

it('recovers a trip read after request failures and leaves the picker closed after switching accounts', async () => {
  const { plan, trips, isCurrent } = setupPlan()
  trips.list.mockRejectedValueOnce(new TypeError('offline'))
  await plan.refresh()
  expect(plan.getSnapshot()).toMatchObject({ access: 'failed', detail: null })
  await plan.refresh()
  trips.read.mockRejectedValueOnce(new TypeError('offline'))
  await plan.openTrip(trip.id)
  expect(plan.getSnapshot()).toMatchObject({
    access: 'ready',
    view: 'list',
    error: 'request',
  })
  await plan.openTrip(trip.id)
  expect(plan.getSnapshot().detail).toEqual(trip)
  trips.read.mockResolvedValueOnce(assigned)
  await plan.refresh()
  expect(plan.getSnapshot().detail).toEqual(assigned)

  isCurrent.mockReturnValue(false)
  await plan.refresh()
  expect(plan.getSnapshot()).toMatchObject({ access: 'loading', detail: null, trips: [] })
  expect(trips.list).toHaveBeenCalledTimes(3)
})
