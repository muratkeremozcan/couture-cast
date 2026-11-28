// Learning path Step 88: Wear log.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-88-wear-log
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { wearLogSelectionKey, type WearLogResponse } from '../src/contracts/http/wear-log'
import { ResponseError, type WardrobeApi } from '../src/generated'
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
  const promise = new Promise<T>((complete) => {
    resolve = complete
  })
  return { promise, resolve }
}

function setup() {
  const api = {
    getWearLogStatus: vi
      .fn<WardrobeApi['getWearLogStatus']>()
      .mockResolvedValue({ data: unlogged }),
    logWear: vi.fn<WardrobeApi['logWear']>().mockResolvedValue({ data: logged }),
    undoWear: vi.fn<WardrobeApi['undoWear']>().mockResolvedValue({ data: unlogged }),
  }
  const getApi = vi.fn(() => api)
  const isCurrent = vi.fn(() => true)
  const control = createWearLogControl({
    getSelection: () => selection,
    getApi,
    isCurrent,
  })
  return { api, control, isCurrent }
}

afterEach(() => vi.useRealTimers())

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
  const first = createTodayWearSelection('original', 'clear', 'First', [top])
  const refresh = createTodayWearSelection('refreshed', 'rain', 'Refreshed', [top])
  expect(first).toEqual({
    kind: 'today',
    outfitId: 'original',
    weather: 'clear',
    title: 'First',
    composition: [{ slotIndex: 0, category: 'top', kind: 'garment', itemId: 'top-1' }],
  })
  expect(wearLogSelectionKey(refresh)).toBe(wearLogSelectionKey(first))
  expect(
    wearLogSelectionKey(
      createTodayWearSelection('original', 'clear', 'First', [
        { ...top, itemId: 'top-2' },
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

it('refreshes after a stale write and clears state after access is revoked', async () => {
  const { api, control } = setup()
  const locked = new ResponseError(new Response(null, { status: 409 }))
  const nextDay = { ...unlogged, wornOn: '2026-11-21' }
  onTestFinished(control.start(() => false))
  await control.refresh()
  api.logWear.mockRejectedValueOnce(locked)
  api.getWearLogStatus.mockResolvedValueOnce({ data: nextDay })
  await expect(control.mutate('log', control.getSnapshot().status)).rejects.toBe(locked)
  await control.refresh()
  expect(control.getSnapshot().status?.data).toEqual(nextDay)
  api.getWearLogStatus.mockRejectedValueOnce(
    new ResponseError(new Response(null, { status: 403 }))
  )
  await control.refresh()
  expect(control.getSnapshot()).toEqual({
    status: null,
    unavailable: true,
    loading: false,
    writing: false,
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
})
