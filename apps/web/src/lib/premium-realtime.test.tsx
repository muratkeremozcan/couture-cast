// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
// Story CC-8.5 AC4: `usePremiumUpdates` opens one `/premium` socket for the page while any
// section listens, hands it the bearer the premium GETs send, rings every listener, and closes
// with the last one. The socket client itself (`connectPremiumTransport`) is the replaced seam;
// the real `createSharedPremiumTransport` runs underneath.
import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as ApiClientModule from '@couture/api-client'
import { signInFixtureMember } from '../test-utils/member-session'

type TransportOptions = Parameters<typeof ApiClientModule.connectPremiumTransport>[0]

const transport = vi.hoisted(() => ({
  opened: [] as { options: TransportOptions; disconnect: ReturnType<typeof vi.fn> }[],
}))

vi.mock('@couture/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiClientModule>()
  return {
    ...actual,
    connectPremiumTransport: (options: TransportOptions) => {
      const disconnect = vi.fn()
      transport.opened.push({ options, disconnect })
      return disconnect
    },
  }
})

const { usePremiumUpdates } = await import('./premium-realtime')

beforeEach(() => {
  transport.opened.length = 0
  window.sessionStorage.clear()
})

afterEach(() => {
  window.sessionStorage.clear()
})

describe('usePremiumUpdates (CC-8.5 AC4)', () => {
  it('8.5-WEB-HOOK-01 opens nothing while disabled', () => {
    renderHook(() => usePremiumUpdates(vi.fn(), false))
    expect(transport.opened).toHaveLength(0)
  })

  it('8.5-WEB-HOOK-02 two listeners share one socket and each bell reaches both', () => {
    const plan = vi.fn()
    const palette = vi.fn()
    const first = renderHook(() => usePremiumUpdates(plan, true))
    const second = renderHook(() => usePremiumUpdates(palette, true))

    expect(transport.opened).toHaveLength(1)
    transport.opened[0]!.options.updated()
    expect(plan).toHaveBeenCalledOnce()
    expect(palette).toHaveBeenCalledOnce()

    first.unmount()
    expect(transport.opened[0]!.disconnect).not.toHaveBeenCalled()
    second.unmount()
    expect(transport.opened[0]!.disconnect).toHaveBeenCalledOnce()
  })

  it('8.5-WEB-HOOK-03 a bell calls the latest callback, without reopening the socket', () => {
    const before = vi.fn()
    const after = vi.fn()
    const view = renderHook(({ onUpdate }) => usePremiumUpdates(onUpdate, true), {
      initialProps: { onUpdate: before },
    })
    view.rerender({ onUpdate: after })

    transport.opened[0]!.options.updated()
    expect(before).not.toHaveBeenCalled()
    expect(after).toHaveBeenCalledOnce()
    expect(transport.opened).toHaveLength(1)
    view.unmount()
  })

  it('8.5-WEB-HOOK-04 turning a listener off closes the socket, turning it on reopens one', () => {
    const view = renderHook(({ enabled }) => usePremiumUpdates(vi.fn(), enabled), {
      initialProps: { enabled: true },
    })
    view.rerender({ enabled: false })
    expect(transport.opened[0]!.disconnect).toHaveBeenCalledOnce()
    view.rerender({ enabled: true })
    expect(transport.opened).toHaveLength(2)
    view.unmount()
  })

  it('8.5-WEB-HOOK-05 the socket carries the bearer the premium GETs send, and none when signed out', async () => {
    const view = renderHook(() => usePremiumUpdates(vi.fn(), true))
    const { token } = transport.opened[0]!.options

    await expect(token()).resolves.toBeUndefined()
    signInFixtureMember('test-token-premium-socket')
    await expect(token()).resolves.toBe('test-token-premium-socket')
    view.unmount()
  })
})
