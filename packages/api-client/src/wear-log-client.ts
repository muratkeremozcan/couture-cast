import type { TodaySlot } from '@couture/utils'
import {
  wearLogResponseSchema,
  type WearLogResponse,
  type WearLogSelection,
} from './contracts/http/wear-log'
import type { WeatherCondition } from './contracts/http/weather'
import { ResponseError, type WardrobeApi } from './generated'
import { abortError, withRequestDeadline } from './request-deadline'

type Wear = WearLogResponse['data']
type Status = { data: Wear; timeZone: string }
type Snapshot = {
  status: Status | null
  dayRevision: number
  loading: boolean
  unavailable: boolean
  writing: boolean
}
type WearApi = Pick<WardrobeApi, 'getWearLogStatus' | 'logWear' | 'undoWear'>
type Request =
  | { kind: 'status' }
  | { kind: 'log'; wornOn: string }
  | {
      kind: 'undo'
      wornOn: string
      actionId: string
    }
type Mutation = Exclude<Request, { kind: 'status' }>

export function createTodayWearSelection(
  outfitId: string,
  weather: WeatherCondition,
  title: string,
  slots: readonly TodaySlot[]
): WearLogSelection {
  return {
    kind: 'today',
    outfitId,
    weather,
    title,
    composition: slots.map(({ category, kind, itemId }, slotIndex) => ({
      category,
      kind,
      itemId,
      slotIndex,
    })),
  }
}

const INITIAL_SNAPSHOT: Snapshot = {
  status: null,
  dayRevision: 0,
  loading: true,
  unavailable: false,
  writing: false,
}

const UNAVAILABLE_STATUSES = [401, 403, 404]

function hasStatus(error: unknown, statuses: readonly number[]): boolean {
  return error instanceof ResponseError && statuses.includes(error.response.status)
}

function matchesStatus(
  current: Status | null,
  expected: Status | null
): expected is Status {
  return (
    expected !== null &&
    current !== null &&
    current.data.wornOn === expected.data.wornOn &&
    current.data.actionId === expected.data.actionId &&
    current.timeZone === expected.timeZone
  )
}

function wearMutation(
  kind: Mutation['kind'],
  { wornOn, actionId }: Wear
): Mutation | null {
  if (kind === 'log') return { kind, wornOn }
  return actionId ? { kind, wornOn, actionId } : null
}

/** One mounted member/selection. Every write uses the date and receipt the client read. */
export function createWearLogControl({
  getSelection,
  getApi,
  isCurrent,
}: {
  getSelection: () => WearLogSelection
  getApi: () => WearApi | Promise<WearApi | null> | null
  isCurrent: () => boolean
}) {
  let snapshot = INITIAL_SNAPSHOT
  let previousDay: string | undefined
  let lifecycle: AbortController | undefined
  let read: { controller: AbortController; promise: Promise<void> } | undefined
  const listeners = new Set<() => void>()

  const publish = (next: Partial<Snapshot>) => {
    snapshot = { ...snapshot, ...next }
    listeners.forEach((listener) => listener())
  }
  const publishStatus = (status: Status) => {
    const day = status.data.wornOn
    const dayChanged = previousDay !== undefined && previousDay !== day
    previousDay = day
    publish({
      status,
      dayRevision: snapshot.dayRevision + Number(dayChanged),
      loading: false,
      unavailable: false,
    })
  }
  const isLive = (session: AbortController) =>
    session === lifecycle && !session.signal.aborted && isCurrent()
  const canWrite = (session: AbortController | undefined): session is AbortController =>
    Boolean(session && isLive(session) && !snapshot.writing)

  const request = (operation: Request, timeZone: string, signals: AbortSignal[]) =>
    withRequestDeadline(15_000, signals, async (signal) => {
      const api = await getApi()
      if (signal.aborted || !isCurrent() || !api)
        throw abortError('Wear log session ended.')
      const input = { selection: getSelection(), timeZone }
      let response: unknown
      switch (operation.kind) {
        case 'status':
          response = await api.getWearLogStatus({ wearLogStatusInput: input }, { signal })
          break
        case 'log':
          response = await api.logWear(
            {
              wearLogInput: { ...input, wornOn: operation.wornOn },
            },
            { signal }
          )
          break
        case 'undo':
          response = await api.undoWear(
            {
              wearLogUndoInput: {
                ...input,
                wornOn: operation.wornOn,
                actionId: operation.actionId,
              },
            },
            { signal }
          )
          break
      }
      return wearLogResponseSchema.parse(response).data
    })

  const refresh = () => {
    const session = lifecycle
    if (!session || !isLive(session) || snapshot.writing) return
    if (read) return read.promise
    const controller = new AbortController()
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    const canPublish = () => isLive(session) && !controller.signal.aborted
    const promise = request({ kind: 'status' }, timeZone, [
      session.signal,
      controller.signal,
    ])
      .then((data) => {
        if (canPublish()) publishStatus({ data, timeZone })
      })
      .catch((error: unknown) => {
        if (!canPublish()) return
        const blocked = hasStatus(error, UNAVAILABLE_STATUSES)
        publish({
          status: blocked ? null : snapshot.status,
          loading: false,
          unavailable: blocked,
        })
      })
      .finally(() => {
        if (read?.controller === controller) read = undefined
      })
    read = { controller, promise }
    return promise
  }

  const mutate = async (
    kind: Mutation['kind'],
    expected: Status | null
  ): Promise<Wear | false> => {
    const session = lifecycle
    if (!canWrite(session)) return false
    if (!expected && kind === 'log') {
      await refresh()
      expected = snapshot.status
    }
    if (!canWrite(session) || !matchesStatus(snapshot.status, expected)) return false
    if (kind === 'log' && expected.data.logged) return expected.data
    const operation = wearMutation(kind, expected.data)
    if (!operation) return false
    read?.controller.abort()
    read = undefined
    publish({ writing: true })
    let needsStatus = false
    try {
      const data = await request(operation, expected.timeZone, [session.signal])
      if (!isLive(session)) return false
      publishStatus({ data, timeZone: expected.timeZone })
      return data
    } catch (error) {
      needsStatus = hasStatus(error, [...UNAVAILABLE_STATUSES, 409])
      throw error
    } finally {
      if (isLive(session)) {
        publish({ writing: false })
        if (needsStatus) void refresh()
      }
    }
  }

  return {
    start(shouldPoll: () => boolean) {
      const session = new AbortController()
      lifecycle = session
      if (snapshot.writing) publish({ writing: false })
      void refresh()
      const interval = setInterval(() => {
        if (shouldPoll()) void refresh()
      }, 60_000)
      return () => {
        session.abort()
        clearInterval(interval)
        if (lifecycle === session) {
          lifecycle = undefined
          read = undefined
        }
      }
    },
    refresh,
    mutate,
    getSnapshot: () => snapshot,
    getServerSnapshot: () => INITIAL_SNAPSHOT,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
