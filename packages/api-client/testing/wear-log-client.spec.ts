// Learning path Step 88: Wear log.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-88-wear-log
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { wearLogSelectionKey, type WearLogResponse } from '../src/contracts/http/wear-log'
import { ResponseError, type WardrobeApi } from '../src/generated'
import { createWearLogFixture } from '../src/testing/wear-log-fixtures'
import { createTodayWearSelection, createWearLogControl } from '../src/wear-log-client'

const selection = { kind: 'saved-look', savedLookId: 'saved-look-1' } as const
const actionId = '00000000-0000-4000-8000-000000000731'
const unlogged = {
  wornOn: '2026-11-20',
  logged: false,
  actionId: null,
  savedLookId: 'saved-look-1',
}
const logged = { ...unlogged, logged: true, actionId }

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((complete, fail) => {
    resolve = complete
    reject = fail
  })
  return { promise, resolve, reject }
}

function setup() {
  const api = {
    getWearLogStatus: vi
      .fn<WardrobeApi['getWearLogStatus']>()
      .mockResolvedValue({ data: unlogged }),
    logWear: vi.fn<WardrobeApi['logWear']>().mockResolvedValue({ data: logged }),
    undoWear: vi.fn<WardrobeApi['undoWear']>().mockResolvedValue({ data: unlogged }),
  }
  const getApi = vi.fn((): typeof api | null => api)
  const isCurrent = vi.fn(() => true)
  const control = createWearLogControl({
    getSelection: () => selection,
    getApi,
    isCurrent,
  })
  return { api, control, getApi, isCurrent }
}

afterEach(() => vi.useRealTimers())

it('keeps Today snapshot provenance and rejects a stale undo after logging the look again', () => {
  const store = createWearLogFixture(unlogged.wornOn)
  const input = {
    selection: createTodayWearSelection('original', 'clear', 'Morning', [
      {
        category: 'top',
        kind: 'garment',
        itemId: 'top-1',
        art: { key: 'top', primary: '#112233', secondary: '#445566' },
      },
    ]),
    timeZone: 'America/Chicago',
    wornOn: unlogged.wornOn,
  }
  const first = store.log(input).data
  const fromSnapshot = {
    ...input,
    selection: { kind: 'saved-look' as const, savedLookId: first.savedLookId! },
    actionId: first.actionId!,
  }
  expect(store.status(fromSnapshot).data).toEqual(first)
  expect(store.undo(fromSnapshot)).toEqual({
    status: 200,
    body: { data: { ...unlogged, savedLookId: null } },
  })
  const current = store.log(input).data
  expect(store.undo({ ...input, actionId: first.actionId! })).toMatchObject({
    status: 409,
    body: { message: 'WEAR_LOG_STALE_ACTION' },
  })
  expect(store.status(input).data).toEqual(current)
  expect(store.status(fromSnapshot).data.savedLookId).toBeNull()
})

it('keeps the same selection identity across recommendation changes and sends no image metadata', () => {
  const top = {
    category: 'top' as const,
    kind: 'garment' as const,
    itemId: 'top-1',
    imageAccess: {
      url: 'https://images.example.test/top.png',
      expiresAt: '2026-11-20T12:00:00.000Z',
    },
    art: { key: 'top', primary: '#112233', secondary: '#445566' },
  }
  const shoes = {
    ...top,
    category: 'shoes' as const,
    kind: 'catalog' as const,
    itemId: 'sample:g:loafers',
  }
  const first = createTodayWearSelection('original', 'clear', 'First', [top, shoes])
  const refresh = createTodayWearSelection('refreshed', 'rain', 'Refreshed', [top, shoes])
  expect(first).toEqual({
    kind: 'today',
    outfitId: 'original',
    weather: 'clear',
    title: 'First',
    composition: [
      { slotIndex: 0, category: 'top', kind: 'garment', itemId: 'top-1' },
      { slotIndex: 1, category: 'shoes', kind: 'catalog', itemId: 'sample:g:loafers' },
    ],
  })
  expect(wearLogSelectionKey(refresh)).toBe(wearLogSelectionKey(first))
  if (refresh.kind !== 'today') throw new Error('Expected a Today selection')
  expect(
    wearLogSelectionKey({ ...refresh, composition: [...refresh.composition].reverse() })
  ).toBe(wearLogSelectionKey(first))
  expect(wearLogSelectionKey(selection)).toBe('saved-look:saved-look-1')
  expect(
    wearLogSelectionKey(
      createTodayWearSelection('original', 'clear', 'First', [
        { ...top, itemId: 'top-2' },
        shoes,
      ])
    )
  ).not.toBe(wearLogSelectionKey(first))
})

it('uses the read day and original action receipt, deduplicating reads and writes', async () => {
  const { api, control } = setup()
  const change = vi.fn()
  const unsubscribe = control.subscribe(change)
  onTestFinished(() => {
    unsubscribe()
  })
  expect(control.getServerSnapshot().loading).toBe(true)
  expect(await control.mutate('log', null)).toBe(false)
  onTestFinished(control.start(() => false))
  await Promise.all([control.refresh(), control.refresh()])
  expect(api.getWearLogStatus).toHaveBeenCalledTimes(1)
  const initial = control.getSnapshot().status!
  expect(initial.data).toEqual(unlogged)
  expect(await control.mutate('undo', initial)).toBe(false)

  const gate = deferred<WearLogResponse>()
  api.logWear.mockReturnValueOnce(gate.promise)
  const write = control.mutate('log', initial)
  expect(control.getSnapshot().writing).toBe(true)
  expect(control.refresh()).toBeUndefined()
  expect(await control.mutate('log', initial)).toBe(false)
  gate.resolve({ data: logged })
  expect(await write).toEqual(logged)
  expect(api.logWear).toHaveBeenCalledTimes(1)
  expect(api.logWear.mock.calls[0]?.[0]).toEqual({
    wearLogInput: { selection, timeZone: initial.timeZone, wornOn: unlogged.wornOn },
  })
  expect(await control.mutate('undo', initial)).toBe(false)
  expect(await control.mutate('log', control.getSnapshot().status)).toEqual(logged)

  expect(await control.mutate('undo', control.getSnapshot().status)).toEqual(unlogged)
  expect(api.undoWear).toHaveBeenCalledTimes(1)
  expect(api.undoWear.mock.calls[0]?.[0]).toEqual({
    wearLogUndoInput: {
      selection,
      timeZone: initial.timeZone,
      wornOn: unlogged.wornOn,
      actionId,
    },
  })
  expect(control.getSnapshot().writing).toBe(false)
  expect(change).toHaveBeenCalled()
})

it('recovers a missing status before writing and keeps the date after transient errors', async () => {
  const { api, control, getApi } = setup()
  const unavailable = new ResponseError(new Response(null, { status: 503 }))
  getApi.mockReturnValueOnce(null)
  onTestFinished(control.start(() => false))
  await control.refresh()
  expect(control.getSnapshot()).toMatchObject({
    status: null,
    unavailable: false,
    loading: false,
    writing: false,
    dayRevision: 0,
  })

  api.getWearLogStatus.mockRejectedValueOnce(unavailable)
  expect(await control.mutate('log', null)).toBe(false)
  expect(api.logWear).not.toHaveBeenCalled()
  api.logWear.mockRejectedValueOnce(unavailable)
  await expect(control.mutate('log', null)).rejects.toBe(unavailable)
  expect(control.getSnapshot().status?.data).toEqual(unlogged)

  api.getWearLogStatus.mockRejectedValueOnce(unavailable)
  await control.refresh()
  expect(control.getSnapshot().status?.data).toEqual(unlogged)
  expect(await control.mutate('log', control.getSnapshot().status)).toEqual(logged)
})

it.each(['resolve', 'reject'] as const)(
  'ignores a status read that %ss after its account changes',
  async (settle) => {
    const { api, control, isCurrent } = setup()
    const started = deferred<void>()
    const receipt = deferred<WearLogResponse>()
    api.getWearLogStatus.mockImplementationOnce(() => {
      started.resolve()
      return receipt.promise
    })
    const stop = control.start(() => false)
    onTestFinished(stop)
    const reading = control.refresh()
    await started.promise
    isCurrent.mockReturnValue(false)
    if (settle === 'resolve') receipt.resolve({ data: logged })
    else {
      stop()
      receipt.reject(new Error('Stopped account request'))
    }
    await reading
    expect(control.getSnapshot().status).toBeNull()
  }
)

it('refreshes after a stale write and clears state after access is revoked', async () => {
  const { api, control } = setup()
  const locked = new ResponseError(new Response(null, { status: 409 }))
  const nextDay = { ...unlogged, wornOn: '2026-11-21' }
  onTestFinished(control.start(() => false))
  await control.refresh()
  api.logWear.mockRejectedValueOnce(locked)
  api.getWearLogStatus.mockResolvedValue({ data: nextDay })
  await expect(control.mutate('log', control.getSnapshot().status)).rejects.toBe(locked)
  await vi.waitFor(() => expect(control.getSnapshot().status?.data).toEqual(nextDay))
  expect(api.getWearLogStatus).toHaveBeenCalledTimes(2)
  api.getWearLogStatus.mockRejectedValueOnce(
    new ResponseError(new Response(null, { status: 403 }))
  )
  await control.refresh()
  expect(control.getSnapshot()).toEqual({
    status: null,
    unavailable: true,
    loading: false,
    writing: false,
    dayRevision: 1,
  })
})

it('polls only while visible and ignores a write that returns after the account changes', async () => {
  vi.useFakeTimers()
  const { api, control, isCurrent } = setup()
  const visible = vi.fn(() => false)
  const stop = control.start(visible)
  onTestFinished(stop)
  await control.refresh()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(api.getWearLogStatus).toHaveBeenCalledTimes(1)
  visible.mockReturnValue(true)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(api.getWearLogStatus).toHaveBeenCalledTimes(2)

  const started = deferred<void>()
  const response = deferred<WearLogResponse>()
  api.logWear.mockImplementationOnce(() => {
    started.resolve()
    return response.promise
  })
  const write = control.mutate('log', control.getSnapshot().status)
  await started.promise
  isCurrent.mockReturnValue(false)
  response.resolve({ data: logged })
  expect(await write).toBe(false)
  expect(control.getSnapshot().status?.data).toEqual(unlogged)
  isCurrent.mockReturnValue(true)
  onTestFinished(control.start(() => false))
  stop()
  await control.refresh()
  expect(control.getSnapshot().writing).toBe(false)
  expect(api.getWearLogStatus).toHaveBeenCalledTimes(3)
})
