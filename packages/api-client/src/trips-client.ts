import type { SavedLocation } from './contracts/http/locations'
import type { SavedLookListResponse } from './contracts/http/saved-looks'
import {
  createTripInputSchema,
  tripListResponseSchema,
  tripResponseSchema,
  type CreateTripInput,
  type TripDetail,
  type TripSummary,
} from './contracts/http/trips'
import { ResponseError, type TripsApi } from './generated'
import { withRequestDeadline } from './request-deadline'

export function createTripsClient(
  resolveApi: (signal: AbortSignal) => TripsApi | Promise<TripsApi>
) {
  const request = async <T>(
    signal: AbortSignal,
    send: (api: TripsApi, options: RequestInit) => Promise<T>
  ) =>
    withRequestDeadline(10_000, [signal], async (requestSignal) => {
      const api = await resolveApi(requestSignal)
      return send(api, { signal: requestSignal, cache: 'no-store' })
    })

  return {
    async list(signal: AbortSignal) {
      const response = await request(signal, (api, options) =>
        api.apiV1CommercePremiumTripsGet(options)
      )
      return tripListResponseSchema.parse(response).data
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
  view: 'list' | 'create' | 'detail'
  detail: TripDetail | null
  locations: SavedLocation[]
  picker: LookPicker | null
  busy: boolean
  error: 'dates' | 'request' | null
  saved: boolean
}

const initialState: TripsState = {
  access: 'loading',
  trips: [],
  view: 'list',
  detail: null,
  locations: [],
  picker: null,
  busy: false,
  error: null,
  saved: false,
}

/** Account-scoped state for the web and native Trips sections. A new read fences late writes. */
export class TripsPlan {
  private state = initialState
  private request: AbortController | null = null
  private openId: string | null = null
  private readonly listeners = new Set<() => void>()

  constructor(
    private readonly trips: ReturnType<typeof createTripsClient>,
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

  cancel = () => {
    this.request?.abort()
    this.request = null
  }

  private async run<T>(
    send: (signal: AbortSignal) => Promise<T>,
    success: (result: T) => void,
    failure: () => void = () => this.set({ error: 'request' })
  ) {
    if (this.request || !this.isCurrent()) return
    const controller = new AbortController()
    this.request = controller
    const current = () => this.request === controller && this.isCurrent()
    this.set({ busy: true, error: null, saved: false })
    try {
      const result = await send(controller.signal)
      if (current()) success(result)
    } catch (error) {
      if (!current()) return
      if (error instanceof ResponseError && [401, 403].includes(error.response.status)) {
        this.openId = null
        this.set({ ...initialState, access: 'denied' })
      } else {
        failure()
      }
    } finally {
      if (current()) {
        this.request = null
        this.set({ busy: false })
      }
    }
  }

  refresh = () => {
    if (this.request && this.state.access === 'loading') return
    this.cancel()
    this.set(initialState)
    const tripId = this.openId
    return this.run(
      async (signal) => {
        const trips = await this.trips.list(signal)
        const detail =
          tripId && trips.some(({ id }) => id === tripId)
            ? await this.trips.read(tripId, signal)
            : null
        return { trips, detail }
      },
      ({ trips, detail }) => {
        this.openId = detail?.id ?? null
        this.set({ access: 'ready', trips, detail, view: detail ? 'detail' : 'list' })
      },
      () => this.set({ access: 'failed' })
    )
  }

  back = () => {
    this.cancel()
    if (this.state.picker) {
      this.set({ picker: null, busy: false, error: null, saved: false })
      return
    }
    this.openId = null
    this.set({
      view: 'list',
      detail: null,
      locations: [],
      busy: false,
      error: null,
      saved: false,
    })
  }

  newTrip = () => {
    if (this.state.access !== 'ready' || this.request) return
    this.set({ view: 'create' })
    return this.run(this.listLocations, (locations) => this.set({ locations }))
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
        trips.sort(
          (left, right) =>
            right.startDate.localeCompare(left.startDate) ||
            left.id.localeCompare(right.id)
        )
        this.openId = detail.id
        this.set({ view: 'detail', detail: { ...summary, days }, trips, locations: [] })
      }
    )
  }

  openPicker = (date: string) => {
    if (this.state.view !== 'detail' || this.request) return
    this.set({ picker: { date, looks: [], nextOffset: 0 } })
    return this.moreLooks()
  }

  moreLooks = () => {
    const picker = this.state.picker
    if (!picker || picker.nextOffset === null || this.request) return
    const offset = picker.nextOffset
    return this.run(
      (signal) => this.listLooks(offset, signal),
      (page) => {
        const next = page.offset + page.data.length
        this.set({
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
}
