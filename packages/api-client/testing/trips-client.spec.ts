// Learning path Step 90: Trips.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-90-trips
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-91-packing-list
import { expect, it, vi } from 'vitest'
import { createApiClient } from '../src/client'
import type { SavedLocation } from '../src/contracts/http/locations'
import { PREMIUM_PLANNER_DISABLED_MESSAGE } from '../src/contracts/http/planner'
import {
  savedLookListResponseSchema,
  type SavedLookListResponse,
} from '../src/contracts/http/saved-looks'
import {
  TRIPS_PATH,
  tripDateSchema,
  tripResponseSchema,
  type CreateTripInput,
  type TripDetail,
  type TripPackingItem,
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
const packingItem: TripPackingItem = {
  kind: 'catalog',
  category: 'shoes',
  itemId: 'sample:g:loafers',
  label: 'Loafers',
  checked: false,
  revision: 0,
}
const checkedItem: TripPackingItem = { ...packingItem, checked: true, revision: 1 }
const checkInput = {
  kind: packingItem.kind,
  itemId: packingItem.itemId,
  checked: true,
  revision: 0,
}

it('[7.33-CONTRACT] rejects a detail with duplicate dates even when its count is correct', () => {
  const first = trip.days[0]
  const candidate = {
    ...trip,
    endDate: '2027-03-14',
    days: [first, first],
  }
  const parsed = tripResponseSchema.safeParse({ data: candidate })
  expect(parsed).toMatchObject({
    success: false,
    error: {
      issues: [
        { path: ['data', 'days'], message: 'Trip days must cover all dates in order.' },
      ],
    },
  })
})

function setupPlan() {
  type TripsClient = ReturnType<typeof createTripsClient>
  const trips = {
    list: vi.fn<TripsClient['list']>().mockResolvedValue({ data: [summary] }),
    read: vi.fn<TripsClient['read']>().mockResolvedValue(trip),
    create: vi.fn<TripsClient['create']>().mockResolvedValue(trip),
    chooseLook: vi.fn<TripsClient['chooseLook']>().mockResolvedValue(assigned),
    readPacking: vi
      .fn<TripsClient['readPacking']>()
      .mockResolvedValue({ items: [packingItem] }),
    updatePacking: vi
      .fn<TripsClient['updatePacking']>()
      .mockResolvedValue({ items: [checkedItem] }),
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
    .mockResolvedValueOnce(Response.json({ data: [summary], nextCursor: 'trip-next' }))
    .mockResolvedValueOnce(Response.json({ data: [] }))
    .mockResolvedValueOnce(
      Response.json(
        savedLookListResponseSchema.parse({
          data: [look],
          total: 2,
          offset: 1,
          limit: 24,
        })
      )
    )
  const api = createApiClient(origin, { accessToken: 'member-bearer', fetchApi })
  const resolveApi = vi.fn((_signal: AbortSignal) => Promise.resolve(api))
  const client = createTripsClient(resolveApi)
  const { signal } = new AbortController()

  await expect(client.list(signal)).resolves.toEqual({ data: [summary] })
  await expect(client.create(input, signal)).resolves.toEqual(trip)
  await expect(client.read(trip.id, signal)).resolves.toEqual(trip)
  await expect(
    client.chooseLook(trip.id, summary.startDate, 'selected-look', signal)
  ).resolves.toEqual(assigned)
  await expect(client.read(trip.id, signal)).rejects.toMatchObject({ name: 'ZodError' })
  await expect(client.list(signal, 'trip-previous')).resolves.toEqual({
    data: [summary],
    nextCursor: 'trip-next',
  })
  await expect(client.listLocations(signal)).resolves.toEqual([])
  await expect(client.listLooks(1, signal)).resolves.toMatchObject({
    data: [look],
    offset: 1,
  })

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
    [`${collection}?cursor=trip-previous`, 'GET', undefined],
    [`${origin}/api/v1/locations`, 'GET', undefined],
    [
      `${origin}/api/v1/wardrobe/saved-looks?includeToday=true&sort=created_desc&limit=24&offset=1`,
      'GET',
      undefined,
    ],
  ])
  for (const [index, [, init]] of fetchApi.mock.calls.entries()) {
    expect(init?.cache).toBe('no-store')
    expect(init?.signal).toBe(resolveApi.mock.calls[index]?.[0])
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer member-bearer')
  }
})

it('[7.34-CONTRACT] sends revisions in the private packing request and validates the response', async () => {
  const origin = 'https://api.synthetic.test'
  const fetchApi = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ data: { items: [packingItem] } }))
    .mockResolvedValueOnce(Response.json({ data: { items: [checkedItem] } }))
    .mockResolvedValueOnce(
      Response.json({ data: { items: [{ ...checkedItem, revision: -1 }] } })
    )
  const api = createApiClient(origin, { accessToken: 'member-bearer', fetchApi })
  const resolveApi = vi.fn((_signal: AbortSignal) => api)
  const client = createTripsClient(resolveApi)
  const { signal } = new AbortController()

  await expect(client.readPacking(trip.id, signal)).resolves.toEqual({
    items: [packingItem],
  })
  await expect(client.updatePacking(trip.id, checkInput, signal)).resolves.toEqual({
    items: [checkedItem],
  })
  await expect(client.readPacking(trip.id, signal)).rejects.toMatchObject({
    name: 'ZodError',
  })
  await expect(
    client.updatePacking(trip.id, { ...checkInput, revision: -1 }, signal)
  ).rejects.toMatchObject({ name: 'ZodError' })

  const path = `${origin}${TRIPS_PATH}/${trip.id}/packing`
  expect(
    fetchApi.mock.calls.map(([url, init]) => [url, init?.method, init?.body])
  ).toEqual([
    [path, 'GET', undefined],
    [path, 'PUT', JSON.stringify(checkInput)],
    [path, 'GET', undefined],
  ])
  for (const [index, [, init]] of fetchApi.mock.calls.entries()) {
    expect(init?.cache).toBe('no-store')
    expect(init?.signal).toBe(resolveApi.mock.calls[index]?.[0])
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer member-bearer')
  }
})

it('[7.34-SAVE] refreshes a conflicting checklist and preserves revised state on reopen', async () => {
  const { plan, trips } = setupPlan()
  await plan.refresh()
  await plan.openTrip(trip.id)
  await plan.openPacking()
  expect(plan.getSnapshot()).toMatchObject({ view: 'packing', packing: [packingItem] })

  trips.updatePacking.mockRejectedValueOnce(
    new ResponseError(new Response(null, { status: 409 }))
  )
  trips.readPacking.mockResolvedValue({ items: [checkedItem] })
  await plan.updatePacking(packingItem, true)
  expect(trips.updatePacking).toHaveBeenCalledExactlyOnceWith(
    trip.id,
    checkInput,
    expect.any(AbortSignal)
  )
  expect(trips.readPacking).toHaveBeenCalledTimes(2)
  expect(plan.getSnapshot()).toMatchObject({
    view: 'packing',
    packing: [checkedItem],
    error: 'packingConflict',
  })

  await plan.refresh()
  expect(trips.readPacking).toHaveBeenCalledTimes(3)
  expect(plan.getSnapshot()).toMatchObject({
    view: 'packing',
    packing: [checkedItem],
    error: null,
  })
  plan.back()
  expect(plan.getSnapshot()).toMatchObject({
    view: 'detail',
    detail: trip,
    packing: null,
  })
  await plan.openPacking()
  expect(trips.readPacking).toHaveBeenCalledTimes(4)
  expect(plan.getSnapshot()).toMatchObject({ view: 'packing', packing: [checkedItem] })
})

it.each(['packing', 'detail'] as const)(
  '[7.34-PRIVATE] discards a save when reauthorization from %s denies access',
  async (view) => {
    const { plan, trips } = setupPlan()
    await plan.refresh()
    await plan.openTrip(trip.id)
    await plan.openPacking()
    let finishWrite!: (value: { items: TripPackingItem[] }) => void
    trips.updatePacking.mockReturnValueOnce(
      new Promise((resolve) => {
        finishWrite = resolve
      })
    )
    const oldWrite = plan.updatePacking(packingItem, true)
    const signal = trips.updatePacking.mock.calls[0]?.[2]
    expect(plan.getSnapshot()).toMatchObject({ packing: [packingItem], busy: true })

    if (view === 'detail') plan.back()

    trips.list.mockRejectedValueOnce(
      new ResponseError(new Response(null, { status: 403 }))
    )
    const refresh = plan.refresh()
    expect(signal?.aborted).toBe(view === 'packing')
    expect(plan.getSnapshot()).toMatchObject({ access: 'loading', packing: null })
    await refresh
    expect(signal?.aborted).toBe(true)
    finishWrite({ items: [checkedItem] })
    await oldWrite
    expect(plan.getSnapshot()).toMatchObject({
      access: 'denied',
      packing: null,
      detail: null,
      busy: false,
    })
  }
)

it('[7.34-PRIVATE] lets a different trip load while the first trip saves', async () => {
  const { plan, trips } = setupPlan()
  const secondTrip = { ...trip, id: 'trip-b' }
  let finishWrite!: (value: { items: TripPackingItem[] }) => void
  trips.updatePacking.mockReturnValueOnce(
    new Promise((resolve) => {
      finishWrite = resolve
    })
  )
  await plan.refresh()
  await plan.openTrip(trip.id)
  await plan.openPacking()

  const save = plan.updatePacking(packingItem, true)
  plan.back()
  plan.back()
  trips.read.mockResolvedValueOnce(secondTrip)
  await plan.openTrip(secondTrip.id)
  await plan.openPacking()
  expect(trips.readPacking).toHaveBeenLastCalledWith(
    secondTrip.id,
    expect.any(AbortSignal)
  )

  finishWrite({ items: [checkedItem] })
  await save
  expect(plan.getSnapshot()).toMatchObject({
    view: 'packing',
    detail: secondTrip,
    packing: [packingItem],
    saved: false,
  })
  expect(trips.readPacking).toHaveBeenCalledTimes(2)
})

it('[7.34-PRIVATE] cancels a detached save and its waiting read when the account changes', async () => {
  const { plan, trips, isCurrent } = setupPlan()
  let finishWrite!: (value: { items: TripPackingItem[] }) => void
  trips.updatePacking.mockReturnValueOnce(
    new Promise((resolve) => {
      finishWrite = resolve
    })
  )
  await plan.refresh()
  await plan.openTrip(trip.id)
  await plan.openPacking()

  const save = plan.updatePacking(packingItem, true)
  const signal = trips.updatePacking.mock.calls[0]?.[2]
  plan.back()
  const reopen = plan.openPacking()
  expect(signal?.aborted).toBe(false)
  expect(trips.readPacking).toHaveBeenCalledOnce()
  expect(plan.getSnapshot()).toMatchObject({ view: 'packing', packing: null, busy: true })

  isCurrent.mockReturnValue(false)
  plan.cancel()
  expect(signal?.aborted).toBe(true)
  finishWrite({ items: [checkedItem] })
  await Promise.all([save, reopen])
  expect(trips.readPacking).toHaveBeenCalledOnce()
  expect(plan.getSnapshot()).toMatchObject({ packing: null, saved: false })
})

it('[7.34-SAVE] reads the current checklist after a save fails during Back and reopen', async () => {
  const { plan, trips } = setupPlan()
  let failWrite!: (error: Error) => void
  trips.updatePacking.mockReturnValueOnce(
    new Promise((_resolve, reject) => {
      failWrite = reject
    })
  )
  await plan.refresh()
  await plan.openTrip(trip.id)
  await plan.openPacking()

  const save = plan.updatePacking(packingItem, true)
  plan.back()
  const reopen = plan.openPacking()
  expect(trips.readPacking).toHaveBeenCalledOnce()
  failWrite(new TypeError('Connection lost'))
  await Promise.all([save, reopen])
  expect(trips.readPacking).toHaveBeenCalledTimes(2)
  expect(plan.getSnapshot()).toMatchObject({
    view: 'packing',
    packing: [packingItem],
    saved: false,
    busy: false,
  })
})

it('[7.34-SAVE] keeps the last confirmed checklist when a write fails', async () => {
  const { plan, trips } = setupPlan()
  await plan.refresh()
  await plan.openPacking()
  await plan.updatePacking(packingItem, true)
  await plan.openTrip(trip.id)
  await plan.openPicker(summary.startDate)
  await plan.openPacking()
  expect(trips.readPacking).not.toHaveBeenCalled()
  expect(trips.updatePacking).not.toHaveBeenCalled()
  plan.back()
  await plan.openPacking()

  let refuse!: (error: Error) => void
  trips.updatePacking.mockReturnValueOnce(
    new Promise((_resolve, reject) => {
      refuse = reject
    })
  )
  const save = plan.updatePacking(packingItem, true)
  expect(plan.getSnapshot()).toMatchObject({ packing: [packingItem], busy: true })
  await plan.openPacking()
  await plan.updatePacking(packingItem, true)
  expect(trips.readPacking).toHaveBeenCalledOnce()
  expect(trips.updatePacking).toHaveBeenCalledOnce()

  refuse(new ResponseError(new Response(null, { status: 502 })))
  await save
  expect(plan.getSnapshot()).toMatchObject({
    view: 'packing',
    packing: [packingItem],
    error: 'packingSave',
    saved: false,
    busy: false,
  })
})

it('[7.34-PRIVATE] holds the itinerary and checklist during a foreground refresh', async () => {
  const { plan, trips } = setupPlan()
  await plan.refresh()
  await plan.openTrip(trip.id)
  await plan.openPacking()
  let resolvePacking!: (value: { items: TripPackingItem[] }) => void
  const pending = new Promise<{ items: TripPackingItem[] }>((resolve) => {
    resolvePacking = resolve
  })
  let signal!: AbortSignal
  const readingPacking = new Promise<void>((started) => {
    trips.readPacking.mockImplementationOnce((_tripId, requestSignal) => {
      signal = requestSignal
      started()
      return pending
    })
  })
  const refresh = plan.refresh()
  await readingPacking
  expect(plan.getSnapshot()).toMatchObject({
    access: 'loading',
    detail: null,
    packing: null,
    busy: true,
  })
  await plan.updatePacking(packingItem, true)
  expect(trips.updatePacking).not.toHaveBeenCalled()
  plan.cancel()
  expect(signal.aborted).toBe(true)
  resolvePacking({ items: [checkedItem] })
  await refresh
  expect(plan.getSnapshot()).toMatchObject({ detail: null, packing: null })

  trips.readPacking.mockRejectedValueOnce(new TypeError('Offline'))
  await plan.refresh()
  expect(plan.getSnapshot()).toMatchObject({
    access: 'ready',
    view: 'packing',
    detail: trip,
    packing: null,
    error: 'packingRead',
  })
  await plan.refresh()
  expect(plan.getSnapshot()).toMatchObject({
    access: 'ready',
    detail: trip,
    packing: [packingItem],
  })
  trips.read.mockRejectedValueOnce(new ResponseError(new Response(null, { status: 404 })))
  const packingReads = trips.readPacking.mock.calls.length
  await plan.refresh()
  expect(plan.getSnapshot()).toMatchObject({
    access: 'ready',
    view: 'list',
    detail: null,
    packing: null,
  })
  expect(trips.readPacking.mock.calls).toHaveLength(packingReads)
})

it('[7.34-SAVE] reloads an unavailable checklist before accepting another update', async () => {
  const { plan, trips } = setupPlan()
  await plan.refresh()
  await plan.openTrip(trip.id)
  trips.readPacking.mockRejectedValueOnce(new TypeError('Offline'))
  await plan.openPacking()
  expect(plan.getSnapshot()).toMatchObject({
    view: 'packing',
    packing: null,
    error: 'packingRead',
  })
  await plan.updatePacking(packingItem, true)
  expect(trips.updatePacking).not.toHaveBeenCalled()

  await plan.openPacking()
  trips.updatePacking.mockRejectedValueOnce(
    new ResponseError(new Response(null, { status: 409 }))
  )
  trips.readPacking.mockRejectedValueOnce(new TypeError('Offline'))
  await plan.updatePacking(packingItem, true)
  expect(plan.getSnapshot()).toMatchObject({ packing: null, error: 'packingConflict' })
  await plan.updatePacking(packingItem, true)
  expect(trips.updatePacking).toHaveBeenCalledOnce()

  await plan.openPacking()
  await plan.updatePacking(packingItem, true)
  expect(plan.getSnapshot()).toMatchObject({
    packing: [checkedItem],
    error: null,
    saved: true,
  })
})

it.each([
  { status: 401, access: 'denied' },
  { status: 403, access: 'denied' },
  { status: 503, access: 'failed' },
] as const)(
  '[7.34-PRIVATE] clears the checklist when a conflict refresh returns $status',
  async ({ status, access }) => {
    const { plan, trips } = setupPlan()
    await plan.refresh()
    await plan.openTrip(trip.id)
    await plan.openPacking()
    trips.updatePacking.mockRejectedValueOnce(
      new ResponseError(new Response(null, { status: 409 }))
    )
    trips.readPacking.mockRejectedValueOnce(
      new ResponseError(new Response(null, { status }))
    )

    await plan.updatePacking(packingItem, true)
    expect(plan.getSnapshot()).toMatchObject({
      access,
      packing: null,
      detail: null,
      busy: false,
    })
  }
)

it('[7.33-SAVE] validates a draft, reuses the trip in the list, and assigns the selected day', async () => {
  const { plan, trips, listLocations, listLooks } = setupPlan()
  const later = {
    ...summary,
    id: 'trip-c',
    startDate: '2027-03-14',
    endDate: '2027-03-14',
  }
  const tied = { ...summary, id: 'trip-b' }
  trips.list.mockResolvedValueOnce({ data: [later, tied, summary] })
  const changed = vi.fn()
  const unsubscribe = plan.subscribe(changed)
  await plan.refresh()
  expect(plan.getSnapshot()).toMatchObject({
    access: 'ready',
    trips: [later, tied, summary],
  })
  expect(changed).toHaveBeenCalled()
  changed.mockClear()
  unsubscribe()

  await plan.newTrip()
  expect(listLocations).toHaveBeenCalledOnce()
  await plan.createTrip({ ...input, endDate: '2027-03-27' })
  expect(plan.getSnapshot()).toMatchObject({ view: 'create', error: 'dates' })
  expect(trips.create).not.toHaveBeenCalled()
  expect(tripDateSchema.safeParse('0000-01-01').success).toBe(false)

  await plan.createTrip(input)
  expect(trips.create).toHaveBeenCalledWith(input, expect.any(AbortSignal))
  expect(plan.getSnapshot()).toMatchObject({
    view: 'detail',
    trips: [later, summary, tied],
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

  trips.list.mockResolvedValueOnce({ data: [] })
  trips.read.mockRejectedValueOnce(denied(404))
  await plan.refresh()
  expect(plan.getSnapshot()).toMatchObject({ view: 'list', detail: null, trips: [] })

  isCurrent.mockReturnValue(false)
  await plan.refresh()
  expect(plan.getSnapshot()).toMatchObject({ access: 'loading', detail: null, trips: [] })
  expect(trips.list).toHaveBeenCalledTimes(4)
})

function denied(status: number, message = 'Access denied') {
  return new ResponseError(Response.json({ message }, { status }))
}

const look: SavedLookListResponse['data'][number] = {
  id: 'first-look',
  ownerUserId: 'trip-member',
  source: 'home_sample',
  lookId: 'office-oxford',
  title: 'First look',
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
  createdAt: '2026-11-20T12:00:00Z',
  updatedAt: '2026-11-20T12:00:00Z',
}

it('[7.33-PRIVATE] rechecks access before loading a draft and recovers a failed location read', async () => {
  const { plan, trips, listLocations } = setupPlan()
  await plan.refresh()
  trips.list.mockRejectedValueOnce(denied(403))
  await plan.newTrip()
  expect(listLocations).not.toHaveBeenCalled()
  expect(plan.getSnapshot()).toMatchObject({ access: 'denied', trips: [], locations: [] })

  await plan.refresh()
  listLocations.mockRejectedValueOnce(new TypeError('offline'))
  await plan.newTrip()
  expect(plan.getSnapshot()).toMatchObject({
    view: 'create',
    error: 'request',
    locations: [],
  })
  await plan.newTrip()
  expect(plan.getSnapshot()).toMatchObject({ view: 'create', error: null, locations: [] })

  listLocations.mockRejectedValueOnce(denied(401))
  await plan.newTrip()
  expect(plan.getSnapshot()).toMatchObject({ access: 'denied', trips: [], locations: [] })
})

it('[7.33-PRIVATE] confirms each page, deduplicates look options, and clears them on consent denial', async () => {
  const { plan, trips, listLooks } = setupPlan()
  const nextLook = { ...look, id: 'next-look' }
  listLooks
    .mockResolvedValueOnce({ data: [look], total: 5, limit: 1, offset: 0 })
    .mockResolvedValueOnce({ data: [look, nextLook], total: 5, limit: 2, offset: 1 })
  await plan.refresh()
  await plan.openTrip(trip.id)
  const readsBeforePicker = trips.read.mock.calls.length
  await plan.openPicker(summary.startDate)
  expect(plan.getSnapshot().picker).toMatchObject({ looks: [look], nextOffset: 1 })
  expect(listLooks.mock.calls[0]?.[0]).toBe(0)
  await plan.moreLooks()
  expect(plan.getSnapshot().picker).toMatchObject({
    looks: [look, nextLook],
    nextOffset: 3,
  })
  expect(listLooks.mock.calls[1]?.[0]).toBe(1)
  expect(trips.read).toHaveBeenCalledTimes(readsBeforePicker + 2)

  trips.read.mockRejectedValueOnce(denied(403))
  await plan.moreLooks()
  expect(listLooks).toHaveBeenCalledTimes(2)
  expect(plan.getSnapshot()).toMatchObject({
    access: 'denied',
    trips: [],
    detail: null,
    picker: null,
  })
})

it('loads the next trip page, ignores repeated trip IDs, and stops at the end', async () => {
  const { plan, trips } = setupPlan()
  const next = { ...summary, id: 'trip-b' }
  trips.list
    .mockResolvedValueOnce({ data: [summary], nextCursor: summary.id })
    .mockResolvedValueOnce({ data: [summary, next] })
  await plan.refresh()
  await plan.moreTrips()
  expect(trips.list).toHaveBeenLastCalledWith(expect.any(AbortSignal), summary.id)
  expect(plan.getSnapshot()).toMatchObject({
    trips: [summary, next],
    nextCursor: undefined,
  })
  await plan.moreTrips()
  expect(trips.list).toHaveBeenCalledTimes(2)
})

it('[7.33-PRIVATE] clears an open trip when the Planner switch turns off during save', async () => {
  const { plan, trips } = setupPlan()
  await plan.refresh()
  await plan.openTrip(trip.id)
  await plan.openPicker(summary.startDate)
  trips.chooseLook.mockRejectedValueOnce(denied(503, PREMIUM_PLANNER_DISABLED_MESSAGE))
  await plan.chooseLook('selected-look')
  expect(plan.getSnapshot()).toMatchObject({
    access: 'failed',
    trips: [],
    detail: null,
    locations: [],
    picker: null,
    saved: false,
  })
  await plan.refresh()
  expect(plan.getSnapshot()).toMatchObject({
    access: 'ready',
    view: 'list',
    trips: [summary],
  })
})

it('ignores a second recheck while loading and a rejected detail response after cancel', async () => {
  const { plan, trips } = setupPlan()
  let finishList!: (value: Awaited<ReturnType<typeof trips.list>>) => void
  trips.list.mockReturnValueOnce(
    new Promise((resolve) => {
      finishList = resolve
    })
  )
  const load = plan.refresh()
  await plan.refresh()
  expect(trips.list).toHaveBeenCalledTimes(1)
  finishList({ data: [summary] })
  await load

  let failRead!: (error: Error) => void
  trips.read.mockReturnValueOnce(
    new Promise((_resolve, reject) => {
      failRead = reject
    })
  )
  const read = plan.openTrip(trip.id)
  await plan.openTrip(trip.id)
  await plan.openPicker(summary.startDate)
  await plan.createTrip(input)
  expect(trips.read).toHaveBeenCalledTimes(1)
  expect(trips.create).not.toHaveBeenCalled()
  plan.back()
  failRead(new Error('cancelled'))
  await read
  expect(plan.getSnapshot()).toMatchObject({ view: 'list', detail: null, error: null })
})

it('[7.33-PRIVATE] opens a draft after access, keeps its dates on recheck, and repairs a removed destination', async () => {
  const { plan, trips, listLocations } = setupPlan()
  const city: SavedLocation = {
    id: input.locationId,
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
  const replacement = { ...city, id: 'replacement-city', label: 'Spokane' }
  await plan.newTrip()
  plan.updateDraft(input)
  await plan.chooseLook(look.id)
  expect(plan.getSnapshot().draft).toBeNull()
  expect(trips.list).not.toHaveBeenCalled()
  expect(trips.chooseLook).not.toHaveBeenCalled()

  await plan.refresh()
  let finish!: (locations: SavedLocation[]) => void
  listLocations.mockReturnValueOnce(
    new Promise<SavedLocation[]>((resolve) => {
      finish = resolve
    })
  )
  const draft = plan.newTrip()
  plan.updateDraft(input)
  expect(plan.getSnapshot().draft).toEqual({ locationId: '', startDate: '', endDate: '' })
  finish([city, replacement])
  await draft
  plan.updateDraft(input)
  expect(plan.getSnapshot().draft).toEqual(input)

  listLocations.mockResolvedValueOnce([replacement, city])
  const recheck = plan.refresh()
  expect(plan.getSnapshot()).toMatchObject({
    access: 'loading',
    draft: null,
    locations: [],
  })
  await recheck
  expect(plan.getSnapshot()).toMatchObject({
    access: 'ready',
    view: 'create',
    draft: input,
  })
  listLocations.mockResolvedValueOnce([replacement])
  await plan.refresh()
  expect(plan.getSnapshot().draft).toEqual({ ...input, locationId: replacement.id })
})

it('[7.33-PRIVATE] treats denied detail rechecks as access revocation', async () => {
  const { plan, trips } = setupPlan()
  await plan.refresh()
  await plan.openTrip(trip.id)
  trips.read.mockRejectedValueOnce(denied(403))
  await plan.refresh()
  expect(plan.getSnapshot()).toMatchObject({ access: 'denied', trips: [], detail: null })
})
