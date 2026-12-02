// Learning path Step 43: Realtime engagement and push notifications.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-43-realtime-engagement-and-push-notifications
// Learning path Step 82: Suggested Community descriptions.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-82-suggested-community-descriptions
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
import { afterEach, expect, it, vi } from 'vitest'
import {
  withCommunityDescriptionDeadline,
  withRequestDeadline,
} from '../src/request-deadline'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})
it('settled success and failure release their timer and every caller listener', async () => {
  vi.useFakeTimers()
  for (const fails of [false, true]) {
    const owner = new AbortController()
    const remove = vi.spyOn(owner.signal, 'removeEventListener')
    const failure = new Error('request failure')
    let used!: AbortSignal
    const request = withRequestDeadline(
      2000,
      [undefined, null, owner.signal],
      (signal) => {
        used = signal
        return fails ? Promise.reject(failure) : Promise.resolve('result')
      }
    )
    if (fails) await expect(request).rejects.toBe(failure)
    else expect(await request).toBe('result')
    expect(remove).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    owner.abort()
    expect(used.aborted).toBe(false)
  }
})
it.each(['timeout', 'caller', 'already-aborted'] as const)(
  'propagates %s without newer AbortSignal statics and releases all resources',
  async (mode) => {
    vi.useFakeTimers()
    expect(Reflect.has(AbortSignal, 'timeout')).toBe(false)
    expect(Reflect.has(AbortSignal, 'any')).toBe(false)
    const owner = new AbortController()
    const second = new AbortController()
    if (mode === 'already-aborted') owner.abort()
    let used!: AbortSignal
    let finish!: () => void
    const flight = withRequestDeadline(2000, [owner.signal, second.signal], (signal) => {
      used = signal
      return new Promise<void>((resolve) => {
        finish = resolve
      })
    })
    if (mode === 'timeout') {
      await vi.advanceTimersByTimeAsync(1999)
      expect(used.aborted).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
    } else if (mode === 'caller') second.abort()
    expect(used.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    finish()
    await flight
  }
)
it('cleans up a synchronous request setup exception', async () => {
  vi.useFakeTimers()
  const failure = new Error('setup failed')
  await expect(
    withRequestDeadline(2000, [], () => {
      throw failure
    })
  ).rejects.toBe(failure)
  expect(vi.getTimerCount()).toBe(0)
})

it('returns a completed description and releases the caller listener and timer', async () => {
  vi.useFakeTimers()
  const owner = new AbortController()
  const remove = vi.spyOn(owner.signal, 'removeEventListener')
  const request = vi.fn<(signal: AbortSignal) => Promise<string>>()
  request.mockResolvedValue('The photo has blue tones.')

  await expect(withCommunityDescriptionDeadline(owner.signal, request)).resolves.toBe(
    'The photo has blue tones.'
  )
  expect(request).toHaveBeenCalledOnce()
  expect(remove).toHaveBeenCalledExactlyOnceWith('abort', expect.any(Function))
  expect(vi.getTimerCount()).toBe(0)
  owner.abort()
  expect(request.mock.calls[0]?.[0].aborted).toBe(false)
})

it('rejects an already cancelled description before calling the request', async () => {
  vi.useFakeTimers()
  const owner = new AbortController()
  owner.abort()
  const request = vi.fn<(signal: AbortSignal) => Promise<string>>()
  await expect(
    withCommunityDescriptionDeadline(owner.signal, request)
  ).rejects.toMatchObject({
    name: 'AbortError',
  })
  expect(request).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})

it('settles a description when the caller aborts work that is still pending', async () => {
  vi.useFakeTimers()
  const owner = new AbortController()
  const request = vi.fn((_signal: AbortSignal) => new Promise<string>(() => undefined))
  const flight = withCommunityDescriptionDeadline(owner.signal, request)
  await vi.advanceTimersByTimeAsync(0)
  expect(request.mock.calls[0]?.[0].aborted).toBe(false)
  const rejection = expect(flight).rejects.toMatchObject({ name: 'AbortError' })
  owner.abort()
  await rejection
  expect(request.mock.calls[0]?.[0].aborted).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
})

it('settles at five seconds even when the request ignores the abort signal', async () => {
  vi.useFakeTimers()
  const request = vi.fn((_signal: AbortSignal) => new Promise<string>(() => undefined))
  const flight = withCommunityDescriptionDeadline(undefined, request)
  const rejected = vi.fn()
  const settled = flight.catch(rejected)
  await vi.advanceTimersByTimeAsync(4_999)
  expect(request.mock.calls[0]?.[0].aborted).toBe(false)
  expect(rejected).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  await settled
  expect(rejected).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ name: 'TimeoutError' })
  )
  expect(request.mock.calls[0]?.[0].aborted).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
})

it('skips the queued description callback when its caller aborts in the same turn', async () => {
  vi.useFakeTimers()
  const owner = new AbortController()
  const request = vi.fn<() => Promise<string>>()
  const flight = withCommunityDescriptionDeadline(owner.signal, request)
  const rejection = expect(flight).rejects.toMatchObject({ name: 'AbortError' })
  owner.abort()
  await rejection
  expect(request).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})

it('rejects an elapsed deadline before the timed callback has run', async () => {
  vi.useFakeTimers()
  const happenedAt = vi.spyOn(performance, 'now').mockReturnValue(0)
  const request = vi.fn(() => {
    happenedAt.mockReturnValue(5_000)
    return Promise.resolve('A description that arrived at the deadline.')
  })
  await expect(
    withCommunityDescriptionDeadline(undefined, request)
  ).rejects.toMatchObject({
    name: 'TimeoutError',
  })
  expect(request).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('skips dispatch when the clock advances to the deadline before the queued callback', async () => {
  vi.useFakeTimers()
  const happenedAt = vi.spyOn(performance, 'now').mockReturnValue(0)
  const request = vi.fn<() => Promise<string>>()
  const flight = withCommunityDescriptionDeadline(undefined, request)
  happenedAt.mockReturnValue(5_000)
  await expect(flight).rejects.toMatchObject({ name: 'TimeoutError' })
  expect(request).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})

// Story 6.15c AC2 (T6): on SDK 56 the native global fetch is `expo/fetch`. A request it cancels
// rejects with its own FetchError ("fetch failed: ..."), a plain Error, where React Native's fetch
// rejected with an AbortError. Callers tell a deadline or cancellation from a transport failure
// by that name (style-one-piece revokes the photo anchor on it), so the deadline keeps the
// AbortError a cancelled request always produced, whatever the transport throws.
class ExpoFetchError extends Error {
  constructor(message: string) {
    super(`fetch failed: ${message}`)
  }
}
/** A request that rejects the way expo/fetch does once its signal aborts. */
const expoFetchRequest = (signal: AbortSignal) =>
  new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () =>
      reject(new ExpoFetchError('The operation was aborted.'))
    )
  })

it.each(['timeout', 'caller'] as const)(
  'a %s abort that expo/fetch rejects as a plain error settles as an AbortError',
  async (mode) => {
    vi.useFakeTimers()
    const owner = new AbortController()
    const flight = withRequestDeadline(2000, [owner.signal], expoFetchRequest)
    const settled = flight.catch((error: unknown) => error)
    if (mode === 'timeout') await vi.advanceTimersByTimeAsync(2000)
    else owner.abort()
    const error = (await settled) as Error
    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe('AbortError')
    expect(error.cause).toBeInstanceOf(ExpoFetchError)
    expect(vi.getTimerCount()).toBe(0)
  }
)

it('an AbortError from the transport passes through unchanged', async () => {
  vi.useFakeTimers()
  const owner = new AbortController()
  const original = Object.assign(new Error('Aborted'), { name: 'AbortError' })
  const flight = withRequestDeadline(2000, [owner.signal], (signal) => {
    return new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(original))
    })
  })
  const settled = flight.catch((error: unknown) => error)
  owner.abort()
  expect(await settled).toBe(original)
})

it('a transport failure before any abort is not renamed', async () => {
  vi.useFakeTimers()
  const failure = new ExpoFetchError('Network request failed')
  await expect(withRequestDeadline(2000, [], () => Promise.reject(failure))).rejects.toBe(
    failure
  )
})
