// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
// Story CC-8.5 AC4: the native `usePremiumUpdates` opens one `/premium` socket for the app while
// any listener is enabled, with the member's bearer, rings every listener, closes with the last,
// and reopens for a new member. Socket.IO is the replaced boundary; the shared transport and
// `connectPremiumTransport` run for real.
import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const boundary = vi.hoisted(() => {
  class SocketBoundary {
    listeners = new Map<string, ((value?: unknown) => void)[]>()
    on = (name: string, callback: (value?: unknown) => void) => {
      this.listeners.set(name, [...(this.listeners.get(name) ?? []), callback])
      return this
    }
    connect = () => undefined
    disconnected = false
    disconnect = () => {
      this.disconnected = true
    }
    removeAllListeners = () => this.listeners.clear()
    receive(name: string, value?: unknown) {
      for (const callback of this.listeners.get(name) ?? []) callback(value)
    }
  }
  const sockets: {
    url: string
    options: { auth?: { token?: string } }
    socket: SocketBoundary
  }[] = []
  return {
    sockets,
    io: (url: string, options: { auth?: { token?: string } }) => {
      const socket = new SocketBoundary()
      sockets.push({ url, options, socket })
      return socket
    },
  }
})
vi.mock('socket.io-client', () => ({ io: boundary.io }))

const auth = vi.hoisted(() => ({
  token: 'member-a-token' as string | null,
  userListeners: new Set<() => void>(),
  baseUrl: 'https://api.synthetic.test' as string | null,
}))
vi.mock('./mobile-auth', () => ({
  resolveMobileAccessToken: () => Promise.resolve(auth.token),
  subscribeMobileApplicationUser: (listener: () => void) => {
    auth.userListeners.add(listener)
    return () => auth.userListeners.delete(listener)
  },
}))
vi.mock('./api-client', () => ({
  resolveMobileApiBaseUrl: () => {
    if (!auth.baseUrl) throw new Error('EXPO_PUBLIC_API_BASE_URL is not set')
    return auth.baseUrl
  },
}))

import { usePremiumUpdates } from './premium-realtime'

const UPDATE = { version: 1, type: 'premium:update' }
const unmounts: (() => void)[] = []

function listen(onUpdate: () => void, enabled = true) {
  const view = renderHook(({ on }) => usePremiumUpdates(onUpdate, on), {
    initialProps: { on: enabled },
  })
  unmounts.push(view.unmount)
  return view
}

beforeEach(() => {
  boundary.sockets.length = 0
  auth.token = 'member-a-token'
  auth.baseUrl = 'https://api.synthetic.test'
})

afterEach(() => {
  unmounts.splice(0).forEach((unmount) => unmount())
})

describe('native usePremiumUpdates (CC-8.5 AC4)', () => {
  it('8.5-MOB-HOOK-01 opens /premium with the member bearer once for every listener and rings them all', async () => {
    const theme = vi.fn()
    const settings = vi.fn()
    listen(theme)
    listen(settings)

    await waitFor(() => expect(boundary.sockets).toHaveLength(1))
    expect(boundary.sockets[0]!.url).toBe('https://api.synthetic.test/premium')
    expect(boundary.sockets[0]!.options.auth).toEqual({ token: 'member-a-token' })

    boundary.sockets[0]!.socket.receive('premium:update', UPDATE)
    expect(theme).toHaveBeenCalledOnce()
    expect(settings).toHaveBeenCalledOnce()
  })

  it('8.5-MOB-HOOK-02 the socket closes with the last listener', async () => {
    const first = listen(vi.fn())
    const second = listen(vi.fn())
    await waitFor(() => expect(boundary.sockets).toHaveLength(1))

    first.unmount()
    expect(boundary.sockets[0]!.socket.disconnected).toBe(false)
    second.unmount()
    expect(boundary.sockets[0]!.socket.disconnected).toBe(true)
  })

  it('8.5-MOB-HOOK-03 a change of member drops the old socket and opens one with the new bearer', async () => {
    const onUpdate = vi.fn()
    listen(onUpdate)
    await waitFor(() => expect(boundary.sockets).toHaveLength(1))

    auth.token = 'member-b-token'
    for (const listener of [...auth.userListeners]) listener()

    await waitFor(() => expect(boundary.sockets).toHaveLength(2))
    expect(boundary.sockets[0]!.socket.disconnected).toBe(true)
    expect(boundary.sockets[1]!.options.auth).toEqual({ token: 'member-b-token' })
    // The departed member's socket can no longer ring the new member's listeners.
    boundary.sockets[0]!.socket.receive('premium:update', UPDATE)
    expect(onUpdate).not.toHaveBeenCalled()
    boundary.sockets[1]!.socket.receive('premium:update', UPDATE)
    expect(onUpdate).toHaveBeenCalledOnce()
  })

  it('8.5-MOB-HOOK-04 nothing opens while disabled or signed out', async () => {
    listen(vi.fn(), false)
    auth.token = null
    listen(vi.fn())
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(boundary.sockets).toHaveLength(0)
  })

  it('8.5-MOB-HOOK-05 a build with no API base URL listens to nothing and does not throw', async () => {
    auth.baseUrl = null
    expect(() => listen(vi.fn())).not.toThrow()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(boundary.sockets).toHaveLength(0)
  })
})
