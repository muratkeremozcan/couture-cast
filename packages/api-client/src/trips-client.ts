import {
  listSavedLocationsResponseSchema,
  type SavedLocation,
} from './contracts/http/locations'
import {
  savedLookListResponseSchema,
  type SavedLookListResponse,
} from './contracts/http/saved-looks'
import {
  createTripInputSchema,
  tripListResponseSchema,
  tripPackingResponseSchema,
  tripResponseSchema,
  updateTripPackingInputSchema,
  type CreateTripInput,
  type TripDetail,
  type TripPackingItem,
  type TripSummary,
  type UpdateTripPackingInput,
} from './contracts/http/trips'
import {
  ResponseError,
  type LocationsApi,
  type TripsApi,
  type WardrobeApi,
} from './generated'
import { abortError, withRequestDeadline } from './request-deadline'

type TripApi = TripsApi &
  Pick<LocationsApi, 'apiV1LocationsGet'> &
  Pick<WardrobeApi, 'apiV1WardrobeSavedLooksGet'>

export function createTripsClient(
  resolveApi: (signal: AbortSignal) => TripApi | Promise<TripApi>,
  execute: <T>(send: () => Promise<T>, signal: AbortSignal) => Promise<T> = (send) =>
    send()
) {
  function request<T>(
    signal: AbortSignal,
    send: (api: TripApi, options: RequestInit) => Promise<T>
  ) {
    return withRequestDeadline(10_000, [signal], (requestSignal) =>
      execute(async () => {
        const api = await resolveApi(requestSignal)
        return send(api, { signal: requestSignal, cache: 'no-store' })
      }, requestSignal)
    )
  }

  return {
    async listLocations(this: void, signal: AbortSignal) {
      const response = await request(signal, (api, options) =>
        api.apiV1LocationsGet(options)
      )
      return listSavedLocationsResponseSchema.parse(response).data
    },
    async listLooks(this: void, offset: number, signal: AbortSignal) {
      const response = await request(signal, (api, options) =>
        api.apiV1WardrobeSavedLooksGet(
          {
            includeToday: 'true',
            sort: 'created_desc',
            limit: 24,
            offset,
          },
          options
        )
      )
      return savedLookListResponseSchema.parse(response)
    },
    async list(signal: AbortSignal, cursor?: string) {
      const response = await request(signal, (api, options) =>
        api.apiV1CommercePremiumTripsGet({ cursor }, options)
      )
      return tripListResponseSchema.parse(response)
    },
    async read(tripId: string, signal: AbortSignal) {
      const response = await request(signal, (api, options) =>
        api.apiV1CommercePremiumTripsTripIdGet({ tripId }, options)
      )
      return tripResponseSchema.parse(response).data
    },
    async create(input: CreateTripInput, signal: AbortSignal) {
      const response = await request(signal, (api, options) =>
        api.apiV1CommercePremiumTripsPost({ createTripInput: input }, options)
      )
      return tripResponseSchema.parse(response).data
    },
    async chooseLook(
      tripId: string,
      date: string,
      savedLookId: string,
      signal: AbortSignal
    ) {
      const response = await request(signal, (api, options) =>
        api.apiV1CommercePremiumTripsTripIdDaysPut(
          { tripId, chooseTripLookInput: { date, savedLookId } },
          options
        )
      )
      return tripResponseSchema.parse(response).data
    },
    async readPacking(tripId: string, signal: AbortSignal) {
      const response = await request(signal, (api, options) =>
        api.apiV1CommercePremiumTripsTripIdPackingGet({ tripId }, options)
      )
      return tripPackingResponseSchema.parse(response).data
    },
    async updatePacking(
      tripId: string,
      input: UpdateTripPackingInput,
      signal: AbortSignal
    ) {
      const updateTripPackingInput = updateTripPackingInputSchema.parse(input)
      const response = await request(signal, (api, options) =>
        api.apiV1CommercePremiumTripsTripIdPackingPut(
          { tripId, updateTripPackingInput },
          options
        )
      )
      return tripPackingResponseSchema.parse(response).data
    },
  }
}

type LookPicker = {
  date: string
  looks: SavedLookListResponse['data']
  nextOffset: number | null
}

type TripsState = {
  access: 'loading' | 'ready' | 'denied' | 'failed'
  trips: TripSummary[]
  nextCursor: string | undefined
  view: 'list' | 'create' | 'detail' | 'packing'
  detail: TripDetail | null
  packing: TripPackingItem[] | null
  locations: SavedLocation[]
  draft: CreateTripInput | null
  picker: LookPicker | null
  busy: boolean
  error: 'dates' | 'request' | 'packingRead' | 'packingSave' | 'packingConflict' | null
  saved: boolean
}

const initialState: TripsState = {
  access: 'loading',
  trips: [],
  nextCursor: undefined,
  view: 'list',
  detail: null,
  packing: null,
  locations: [],
  draft: null,
  picker: null,
  busy: false,
  error: null,
  saved: false,
}

function restoreDestination(
  draft: CreateTripInput,
  locations: SavedLocation[]
): CreateTripInput {
  const selected = locations.find(({ id }) => id === draft.locationId) ?? locations[0]
  return { ...draft, locationId: selected?.id ?? '' }
}

function compareTrips(left: TripSummary, right: TripSummary): number {
  return right.startDate.localeCompare(left.startDate) || left.id.localeCompare(right.id)
}

function requestStatus(error: unknown): number | null {
  return error instanceof ResponseError ? error.response.status : null
}

/** Account-scoped state for the web and native Trips sections. */
export class TripsPlan {
  private state = initialState
  private request: AbortController | null = null
  private openId: string | null = null
  private readonly packingWrites = new Map<
    string,
    { controller: AbortController; pending: Promise<unknown> }
  >()
  private readonly listeners = new Set<() => void>()

  constructor(
    private readonly trips: Pick<
      ReturnType<typeof createTripsClient>,
      'list' | 'read' | 'create' | 'chooseLook' | 'readPacking' | 'updatePacking'
    >,
    private readonly listLocations: (signal: AbortSignal) => Promise<SavedLocation[]>,
    private readonly listLooks: (
      offset: number,
      signal: AbortSignal
    ) => Promise<SavedLookListResponse>,
    private readonly isCurrent: () => boolean
  ) {}

  getSnapshot = () => this.state

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private set(patch: Partial<TripsState>) {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }

  private cancelRequest() {
    this.request?.abort()
    this.request = null
  }

  cancel = () => {
    this.cancelRequest()
    for (const { controller } of this.packingWrites.values()) controller.abort()
    this.packingWrites.clear()
  }

  private async readPackingAfterWrite(tripId: string, signal: AbortSignal) {
    const write = this.packingWrites.get(tripId)
    if (write && !write.controller.signal.aborted) {
      // Read server state after the save settles, including conflicts or uncertain failures.
      await write.pending.catch(() => undefined)
      if (signal.aborted || !this.isCurrent()) throw abortError('Trip request superseded')
    }
    return this.trips.readPacking(tripId, signal)
  }

  private async run<T>(
    send: (signal: AbortSignal) => Promise<T>,
    success: (result: T) => void,
    failure: () => void = () => this.set({ error: 'request' }),
    packingTripId?: string
  ) {
    if (this.request || !this.isCurrent()) return
    const controller = new AbortController()
    this.request = controller
    const current = () => this.request === controller && this.isCurrent()
    this.set({ busy: true, error: null, saved: false })
    try {
      const pending = send(controller.signal)
      if (packingTripId !== undefined) {
        this.packingWrites.set(packingTripId, { controller, pending })
      }
      const result = await pending
      if (current()) success(result)
    } catch (error) {
      if (!current()) return
      const status = requestStatus(error)
      if (status === 401 || status === 403 || status === 503) {
        this.cancel()
        this.openId = null
        this.set({ ...initialState, access: status === 503 ? 'failed' : 'denied' })
      } else {
        failure()
      }
    } finally {
      if (
        packingTripId !== undefined &&
        this.packingWrites.get(packingTripId)?.controller === controller
      ) {
        this.packingWrites.delete(packingTripId)
      }
      if (current()) {
        this.request = null
        this.set({ busy: false })
      }
    }
  }

  refresh = async () => {
    if (this.request && this.state.access === 'loading') return
    const { draft, view } = this.state
    const packingOpen = view === 'packing'
    this.cancelRequest()
    this.set({ ...initialState, ...(packingOpen && { view: 'packing' }) })
    const tripId = this.openId
    await this.run(
      async (signal) => {
        const page = await this.trips.list(signal)
        const detail = tripId
          ? await this.trips.read(tripId, signal).catch((error: unknown) => {
              if (requestStatus(error) === 404) return null
              throw error
            })
          : null
        const locations = draft ? await this.listLocations(signal) : []
        let packing: TripPackingItem[] | null = null
        if (packingOpen && detail && !signal.aborted && this.isCurrent()) {
          try {
            const { items } = await this.readPackingAfterWrite(detail.id, signal)
            packing = items
          } catch (error) {
            const status = requestStatus(error)
            if (status === 401 || status === 403 || status === 503) throw error
          }
        }
        return { page, detail, locations, packing }
      },
      ({ page, detail, locations, packing }) => {
        this.openId = detail?.id ?? null
        this.set({
          access: 'ready',
          trips: page.data,
          nextCursor: page.nextCursor,
          detail,
          view: draft ? 'create' : detail ? (packingOpen ? 'packing' : 'detail') : 'list',
          packing,
          error: packingOpen && detail && packing === null ? 'packingRead' : null,
          draft: draft && restoreDestination(draft, locations),
          locations,
        })
      },
      () => this.set({ access: 'failed' })
    )
  }

  moreTrips = () => {
    const { nextCursor, trips } = this.state
    if (!nextCursor || this.request) return
    return this.run(
      (signal) => this.trips.list(signal, nextCursor),
      (page) => {
        const existing = new Set(trips.map(({ id }) => id))
        this.set({
          trips: [...trips, ...page.data.filter(({ id }) => !existing.has(id))].sort(
            compareTrips
          ),
          nextCursor: page.nextCursor,
        })
      }
    )
  }

  back = () => {
    const write = this.openId && this.packingWrites.get(this.openId)
    if (write && write.controller === this.request) {
      // Stop updating the view while keeping the dispatched save available to a reopen.
      this.request = null
    } else {
      this.cancelRequest()
    }
    if (this.state.view === 'packing') {
      this.set({ view: 'detail', packing: null, busy: false, error: null, saved: false })
      return
    }
    if (this.state.picker) {
      this.set({ picker: null, busy: false, error: null, saved: false })
      return
    }
    this.openId = null
    this.set({
      view: 'list',
      detail: null,
      locations: [],
      draft: null,
      busy: false,
      error: null,
      saved: false,
    })
  }

  newTrip = () => {
    if (this.state.access !== 'ready' || this.request) return
    const draft = this.state.draft ?? { locationId: '', startDate: '', endDate: '' }
    this.set({ view: 'create', draft })
    return this.run(
      async (signal) => {
        // Verify Trip access before an independently accessible saved-location read.
        await this.trips.list(signal)
        return this.listLocations(signal)
      },
      (locations) => this.set({ locations, draft: restoreDestination(draft, locations) })
    )
  }

  updateDraft = (change: Partial<CreateTripInput>) => {
    if (!this.state.draft || this.request) return
    this.set({ draft: { ...this.state.draft, ...change } })
  }

  openTrip = (tripId: string) => {
    if (this.state.access !== 'ready' || this.request) return
    this.openId = tripId
    this.set({ view: 'detail', detail: null })
    return this.run(
      (signal) => this.trips.read(tripId, signal),
      (detail) => this.set({ detail }),
      () => {
        this.openId = null
        this.set({ view: 'list', error: 'request' })
      }
    )
  }

  createTrip = (input: CreateTripInput) => {
    if (this.state.view !== 'create' || this.request) return
    const parsed = createTripInputSchema.safeParse(input)
    if (!parsed.success) {
      this.set({ error: 'dates' })
      return
    }
    return this.run(
      (signal) => this.trips.create(parsed.data, signal),
      (detail) => {
        const { days, ...summary } = detail
        const trips = [summary, ...this.state.trips.filter(({ id }) => id !== detail.id)]
        trips.sort(compareTrips)
        this.openId = detail.id
        this.set({
          view: 'detail',
          detail: { ...summary, days },
          trips,
          locations: [],
          draft: null,
        })
      }
    )
  }

  openPicker = (date: string) => {
    if (this.state.view !== 'detail' || this.request) return
    this.set({ picker: { date, looks: [], nextOffset: 0 } })
    return this.moreLooks()
  }

  moreLooks = () => {
    const { detail, picker } = this.state
    if (!detail || !picker || picker.nextOffset === null || this.request) return
    const offset = picker.nextOffset
    return this.run(
      async (signal) => {
        // The general saved-look list is also available to pending teens.
        const trip = await this.trips.read(detail.id, signal)
        const page = await this.listLooks(offset, signal)
        return { trip, page }
      },
      ({ trip, page }) => {
        const next = page.offset + page.data.length
        this.set({
          detail: trip,
          picker: {
            date: picker.date,
            looks: [
              ...picker.looks,
              ...page.data.filter(
                (look) => !picker.looks.some(({ id }) => id === look.id)
              ),
            ],
            nextOffset:
              page.data.length > 0 && next < page.total && next <= 10_000 ? next : null,
          },
        })
      }
    )
  }

  chooseLook = (savedLookId: string) => {
    const { detail, picker } = this.state
    if (!detail || !picker || this.request) return
    return this.run(
      (signal) => this.trips.chooseLook(detail.id, picker.date, savedLookId, signal),
      (updated) => this.set({ detail: updated, picker: null, saved: true })
    )
  }

  openPacking = () => {
    const { view, detail, picker } = this.state
    if (!detail || picker || this.request || (view !== 'detail' && view !== 'packing'))
      return
    this.set({ view: 'packing', packing: null })
    return this.run(
      (signal) => this.readPackingAfterWrite(detail.id, signal),
      ({ items }) => this.set({ packing: items }),
      () => this.set({ error: 'packingRead' })
    )
  }

  updatePacking = (item: TripPackingItem, checked: boolean) => {
    const { view, detail, packing } = this.state
    if (view !== 'packing' || !detail || !packing || this.request) return
    const { kind, itemId, revision } = item
    return this.run(
      async (signal) => {
        try {
          const { items } = await this.trips.updatePacking(
            detail.id,
            { kind, itemId, checked, revision },
            signal
          )
          return { items, conflict: false }
        } catch (error) {
          if (requestStatus(error) !== 409) throw error
          const items = await this.trips
            .readPacking(detail.id, signal)
            .then((latest) => latest.items)
            .catch((readError: unknown) => {
              const status = requestStatus(readError)
              if (status === 401 || status === 403 || status === 503) throw readError
              return null
            })
          return { items, conflict: true }
        }
      },
      ({ items, conflict }) =>
        this.set({
          packing: items,
          error: conflict ? 'packingConflict' : null,
          saved: !conflict,
        }),
      () => this.set({ error: 'packingSave' }),
      detail.id
    )
  }
}
