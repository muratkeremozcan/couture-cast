// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
import { describe, expect, it, vi } from 'vitest'
import { shareRealtimeDependencies } from './realtime-handshake.js'

/**
 * Review F12: `/community` and `/premium` share one dependency loader (the Nest context and its
 * database pool). Each namespace holds the dependencies by name and releases them by name; the
 * underlying release runs once, only when no namespace holds them, and a later acquire loads a
 * fresh context. A namespace that gave up on a load (its handshake deadline won the race) still
 * releases what it asked for.
 *
 * The loader mirrors `api/realtime.ts`: one memoized context per open period, whose `release`
 * closes it and clears the memo. The invariant every case ends on: each context ever opened is
 * released exactly once, and none while a namespace still holds it.
 */

type Context = { id: number; release: ReturnType<typeof vi.fn<() => Promise<void>>> }

/**
 * A memoizing loader like `api/realtime.ts`. With `held`, each new context stays loading until
 * the test calls `settle()`, so the order of load and release is explicit.
 */
function contextLoader({ held = false } = {}) {
  const contexts: Context[] = []
  const waiting: (() => void)[] = []
  let current: Promise<Context> | undefined
  const load = vi.fn(() => {
    current ??= new Promise<Context>((resolve) => {
      const context: Context = {
        id: contexts.length + 1,
        release: vi.fn(() => {
          current = undefined
          return Promise.resolve()
        }),
      }
      contexts.push(context)
      if (held) waiting.push(() => resolve(context))
      else resolve(context)
    })
    return current
  })
  /** Settles the oldest held load and lets every continuation of it run. */
  const settle = async () => {
    waiting.shift()?.()
    await new Promise((resolve) => setImmediate(resolve))
  }
  const releases = (context: Context) => context.release.mock.calls.length
  return { load, contexts, settle, releases }
}

describe('8.5 F12 shareRealtimeDependencies holds and releases by namespace name', () => {
  it('8.5-UNIT-F12-01 the final release runs the underlying release exactly once', async () => {
    const loader = contextLoader()
    const lease = shareRealtimeDependencies(loader.load)

    await lease.acquire('community')()
    await lease.acquire('premium')()
    await lease.release('community')
    expect(loader.contexts.map(loader.releases)).toEqual([0])

    await lease.release('premium')
    expect(loader.contexts.map(loader.releases)).toEqual([1])
  })

  it('8.5-UNIT-F12-02 one namespace stays active while the other releases: the shared context stays open for it', async () => {
    const loader = contextLoader()
    const lease = shareRealtimeDependencies(loader.load)

    await lease.acquire('community')()
    await lease.acquire('premium')()
    await lease.release('premium')

    // Community keeps working on the same open context after premium left.
    const again = await lease.acquire('community')()
    expect(loader.contexts).toHaveLength(1)
    expect(again).toBe(loader.contexts[0])
    expect(loader.contexts.map(loader.releases)).toEqual([0])

    await lease.release('community')
    expect(loader.contexts.map(loader.releases)).toEqual([1])
  })

  it('8.5-UNIT-F12-03 releasing the same name twice is idempotent: the other holder keeps the context', async () => {
    const loader = contextLoader()
    const lease = shareRealtimeDependencies(loader.load)

    await lease.acquire('community')()
    await lease.acquire('premium')()
    await lease.release('community')
    await lease.release('community')
    expect(loader.contexts.map(loader.releases)).toEqual([0])

    await lease.release('premium')
    await lease.release('premium')
    expect(loader.contexts.map(loader.releases)).toEqual([1])
  })

  it('8.5-UNIT-F12-04 releasing a name that never acquired is a no-op while another namespace holds', async () => {
    const loader = contextLoader()
    const lease = shareRealtimeDependencies(loader.load)

    await lease.acquire('community')()
    await lease.release('premium')
    expect(loader.contexts.map(loader.releases)).toEqual([0])

    await lease.release('community')
    expect(loader.contexts.map(loader.releases)).toEqual([1])
  })

  it('8.5-UNIT-F12-05 a clean reopen after the final release loads a fresh context and releases it once', async () => {
    const loader = contextLoader()
    const lease = shareRealtimeDependencies(loader.load)

    const first = await lease.acquire('premium')()
    await lease.release('premium')
    expect(loader.contexts.map(loader.releases)).toEqual([1])

    const reopened = await lease.acquire('community')()
    expect(loader.load).toHaveBeenCalledTimes(2)
    expect(reopened).not.toBe(first)
    expect(loader.contexts.map(loader.releases)).toEqual([1, 0])

    await lease.release('community')
    expect(loader.contexts.map(loader.releases)).toEqual([1, 1])
  })

  it('8.5-UNIT-F12-06 a namespace that abandons a delayed load does not close it under the namespace still holding it', async () => {
    const loader = contextLoader({ held: true })
    const lease = shareRealtimeDependencies(loader.load)

    // Community starts the load and abandons it (its handshake deadline won); premium holds.
    const community = lease.acquire('community')()
    const premium = lease.acquire('premium')()
    await lease.release('community')
    await loader.settle()
    await Promise.all([community, premium])

    expect(loader.contexts).toHaveLength(1)
    expect(loader.contexts.map(loader.releases)).toEqual([0])

    await lease.release('premium')
    expect(loader.contexts.map(loader.releases)).toEqual([1])
  })

  it('8.5-UNIT-F12-07 a holder released before its delayed load settles leaves no context open once the load settles', async () => {
    const loader = contextLoader({ held: true })
    const lease = shareRealtimeDependencies(loader.load)

    const abandoned = lease.acquire('community')()
    // The handshake deadline won: the namespace drops its hold while the load is in flight,
    // and no other namespace holds or later asks for the dependencies.
    await lease.release('community')
    await loader.settle()
    await abandoned

    expect(loader.contexts.map(loader.releases)).toEqual([1])
  })

  it('8.5-UNIT-F12-08 a delayed load settling after its holder left does not close a context a later holder acquired', async () => {
    const loader = contextLoader({ held: true })
    const lease = shareRealtimeDependencies(loader.load)

    const abandoned = lease.acquire('community')()
    await lease.release('community')
    // Premium arrives while the same memoized load is still in flight, and holds it.
    const premium = lease.acquire('premium')()
    await loader.settle()
    await Promise.all([abandoned, premium])

    expect(loader.contexts.map(loader.releases)).toEqual([0])
    await lease.release('premium')
    expect(loader.contexts.map(loader.releases)).toEqual([1])
  })

  // CodeRabbit review: both namespaces time out on the same cold load; each continuation then
  // finds no holder, and the production release clears the loader memo and closes the app.
  it('8.5-UNIT-F12-09 two namespaces abandoning the same delayed load release it exactly once', async () => {
    const loader = contextLoader({ held: true })
    const lease = shareRealtimeDependencies(loader.load)

    const community = lease.acquire('community')()
    const premium = lease.acquire('premium')()
    await lease.release('community')
    await lease.release('premium')
    await loader.settle()
    await Promise.all([community, premium])

    expect(loader.contexts).toHaveLength(1)
    expect(loader.contexts.map(loader.releases)).toEqual([1])
    // A later idle release of either name finds nothing to close again.
    await lease.release('community')
    await lease.release('premium')
    expect(loader.contexts.map(loader.releases)).toEqual([1])
  })

  it('8.5-UNIT-F12-10 after a doubly abandoned load, the next holder gets a fresh context that stays open until it releases', async () => {
    const loader = contextLoader({ held: true })
    const lease = shareRealtimeDependencies(loader.load)

    const community = lease.acquire('community')()
    const premium = lease.acquire('premium')()
    await lease.release('community')
    await lease.release('premium')
    await loader.settle()
    await Promise.all([community, premium])

    const next = lease.acquire('premium')()
    await loader.settle()
    await expect(next).resolves.toBe(loader.contexts[1])
    expect(loader.contexts.map(loader.releases)).toEqual([1, 0])
    await lease.release('premium')
    expect(loader.contexts.map(loader.releases)).toEqual([1, 1])
  })
})
