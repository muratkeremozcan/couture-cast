/**
 * An abort or deadline error that exists on every runtime. Hermes has no DOMException
 * global, so code that can run on React Native builds a plain Error and callers branch on
 * `error.name`, never on `instanceof DOMException`.
 */
export function abortError(
  message: string,
  name: 'AbortError' | 'TimeoutError' = 'AbortError'
): Error {
  const error = new Error(message)
  error.name = name
  return error
}

/** Portable to React Native's AbortController polyfill. Each call owns its cleanup. */
export async function withRequestDeadline<T>(
  timeoutMs: number,
  signals: readonly (AbortSignal | null | undefined)[],
  request: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController()
  const listeners: { signal: AbortSignal; abort: () => void }[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  const cleanup = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    for (const { signal, abort } of listeners) signal.removeEventListener('abort', abort)
    listeners.length = 0
  }
  const abort = (reason?: unknown) => {
    controller.abort(reason)
    cleanup()
  }
  for (const signal of signals) {
    if (!signal) continue
    if (signal.aborted) {
      abort(signal.reason)
      break
    }
    const listener = () => abort(signal.reason)
    listeners.push({ signal, abort: listener })
    signal.addEventListener('abort', listener, { once: true })
  }
  if (!controller.signal.aborted) timer = setTimeout(() => abort(), timeoutMs)
  try {
    return await request(controller.signal)
  } catch (error) {
    // SDK 56: `expo/fetch` rejects a cancelled request with its own FetchError ("fetch failed:
    // The operation was aborted."), a plain Error, where React Native's fetch rejected with an
    // AbortError. Callers tell a deadline or cancellation from a transport failure by the name, so
    // a rejection after this signal aborted keeps that contract, with the transport's error as
    // its cause. An AbortError or TimeoutError passes through, and so does any failure that
    // happened before an abort.
    if (
      controller.signal.aborted &&
      !(
        error instanceof Error &&
        (error.name === 'AbortError' || error.name === 'TimeoutError')
      )
    ) {
      const cancelled = abortError(
        error instanceof Error ? error.message : 'Request aborted'
      )
      ;(cancelled as Error & { cause?: unknown }).cause = error
      throw cancelled
    }
    throw error
  } finally {
    cleanup()
  }
}

export function withCommunityDescriptionDeadline<T>(
  signal: AbortSignal | undefined,
  request: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const timeoutMs = 5_000
  const deadline = performance.now() + timeoutMs
  return withRequestDeadline(timeoutMs, [signal], async (requestSignal) => {
    const cancellationError = () =>
      signal?.aborted
        ? abortError('Community description request cancelled.')
        : abortError('Community description deadline reached.', 'TimeoutError')
    if (requestSignal.aborted) throw cancellationError()

    let onAbort!: () => void
    const cancelled = new Promise<never>((_, reject) => {
      onAbort = () => reject(cancellationError())
      requestSignal.addEventListener('abort', onAbort, { once: true })
    })
    try {
      const result = await Promise.race([
        cancelled,
        Promise.resolve().then(() => {
          if (requestSignal.aborted || performance.now() >= deadline)
            throw cancellationError()
          return request(requestSignal)
        }),
      ])
      if (requestSignal.aborted || performance.now() >= deadline)
        throw cancellationError()
      return result
    } finally {
      requestSignal.removeEventListener('abort', onAbort)
    }
  })
}
