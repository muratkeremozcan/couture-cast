// Learning path Step 43: Realtime engagement and push notifications.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-43-realtime-engagement-and-push-notifications
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Server as SocketServer } from 'socket.io'
import { afterEach, describe, expect, it } from 'vitest'
import {
  runHandshakeProbe,
  runPreviewProbe,
  targetRefusal,
} from '../../../scripts/probe-community-preview.mjs'

// Story 6.5 round 8 M2: the hosted probe writes (signup, posts, reactions) only to a preview.
// A recording server stands in for the target and answers health with the given environment.
let server: Server | undefined
let io: SocketServer | undefined
afterEach(async () => {
  // Closing the socket.io server also closes the HTTP server it is attached to.
  if (io) await io.close()
  else
    await new Promise<void>((resolve) =>
      server ? server.close(() => resolve()) : resolve()
    )
  io = undefined
  server = undefined
})

async function target(environment: string) {
  const requests: string[] = []
  let upgrades = 0
  server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`)
    response.setHeader('content-type', 'application/json')
    response.end(
      JSON.stringify(
        request.url === '/api/health' ? { status: 'ok', environment } : { data: {} }
      )
    )
  })
  server.on('upgrade', (_request, socket) => {
    upgrades++
    socket.destroy()
  })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return { apiBaseUrl: `http://127.0.0.1:${port}`, requests, upgrades: () => upgrades }
}

describe('probe-community-preview target guard', () => {
  it.each([false, true])(
    'aborts on a production health answer with zero writes (local opt-in %s)',
    async (allowLocalTarget) => {
      const production = await target('production')
      const evidence = await runPreviewProbe({
        apiBaseUrl: production.apiBaseUrl,
        allowLocalTarget,
      })
      expect(evidence.claims.environment).toMatchObject({ status: 'fail' })
      expect(production.requests).toEqual(['GET /api/health'])
      expect(production.upgrades()).toBe(0)
      expect(Object.keys(evidence.claims)).toEqual(['environment'])
    }
  )

  it('admits a preview, and a local test target only on loopback with the opt-in', () => {
    expect(targetRefusal('https://api-preview.example', 'preview')).toBeNull()
    expect(targetRefusal('http://127.0.0.1:4065', 'test', true)).toBeNull()
    expect(targetRefusal('http://127.0.0.1:4065', 'test')).toMatch(
      /writes only to a preview/
    )
    expect(targetRefusal('https://api.example', 'test', true)).toMatch(
      /writes only to a preview/
    )
    expect(targetRefusal('http://localhost:4065', 'production', true)).toMatch(
      /writes only to a preview/
    )
    expect(targetRefusal('https://api-preview.example', null)).toMatch(
      /writes only to a preview/
    )
  })
})

const WEB_ORIGIN = 'https://web-preview.example'
const FOREIGN_ORIGIN = 'https://origin-probe.invalid'
const BYPASS = 'dummy-bypass-for-probe-handshake'

/**
 * A stand-in for the hosted /api/realtime handler with the order of checks
 * community-realtime.server.ts runs: dependencies (a cold instance answers `unavailable`), then
 * the Origin and the bearer (refused with no control payload), then authorization, which denies
 * a member it does not know. Real socket.io and ws on both ends, so the frames are the real
 * engine.io and namespace packets.
 */
async function realtimeTarget({ coldHandshakes = 0, enforceOrigin = true } = {}) {
  const requests: string[] = []
  const handshakes: { origin?: string; bypass?: string }[] = []
  let cold = coldHandshakes
  server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`)
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ status: 'ok', environment: 'preview' }))
  })
  io = new SocketServer(server, {
    path: '/api/realtime',
    addTrailingSlash: false,
    transports: ['websocket'],
    serveClient: false,
  })
  io.of('/community').use((socket, next) => {
    const { origin, host } = socket.handshake.headers
    const bypass = socket.handshake.headers['x-vercel-protection-bypass']
    handshakes.push({ origin, bypass: typeof bypass === 'string' ? bypass : undefined })
    const refuse = (status?: 'denied' | 'unavailable') =>
      next(
        Object.assign(
          new Error('Community connection unavailable.'),
          status ? { data: { version: 1, status } } : {}
        )
      )
    if (cold > 0) {
      cold--
      return refuse('unavailable')
    }
    if (enforceOrigin && origin && origin !== WEB_ORIGIN && new URL(origin).host !== host)
      return refuse()
    const token: unknown = socket.handshake.auth.token
    if (typeof token !== 'string' || !token.endsWith('.couturecast-mobile-e2e'))
      return refuse()
    const { exp } = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()
    ) as { exp: number }
    if (exp * 1000 <= Date.now()) return refuse()
    return refuse('denied')
  })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return { apiBaseUrl: `http://127.0.0.1:${port}`, requests, handshakes }
}

// The automatic PR preview smoke runs this mode on every push: it must stay write-free and
// short, and it must tell an authorization answer apart from a pre-identity refusal.
describe('probe-community-preview handshake mode', () => {
  it('proves the upgrade, the namespace answer and the Origin rule with zero writes, through a cold start', async () => {
    const preview = await realtimeTarget({ coldHandshakes: 1 })
    const evidence = await runHandshakeProbe({
      apiBaseUrl: preview.apiBaseUrl,
      webOrigin: WEB_ORIGIN,
      bypass: BYPASS,
    })
    expect(evidence.mode).toBe('handshake')
    expect(evidence.deployment?.environment).toBe('preview')
    expect(evidence.claims.handshake).toMatchObject({
      status: 'pass',
      httpStatus: 101,
      attempts: 2,
      namespace: { connected: false, control: { version: 1, status: 'denied' } },
    })
    expect(evidence.claims.handshake?.open).toMatchObject({ upgrades: [] })
    expect(evidence.claims.foreignOriginRefused).toMatchObject({
      status: 'pass',
      attempts: 1,
      namespace: { connected: false, control: null },
    })
    expect(evidence.claims.webOriginAllowed).toMatchObject({
      status: 'pass',
      origin: WEB_ORIGIN,
    })
    // Health is the only HTTP request: no signup, no post, no reaction.
    expect(preview.requests).toEqual(['GET /api/health'])
    expect(preview.handshakes.map(({ origin }) => origin)).toEqual([
      undefined,
      undefined,
      FOREIGN_ORIGIN,
      WEB_ORIGIN,
    ])
    // The bypass travels as a header on every upgrade and never into the evidence.
    expect(preview.handshakes.every(({ bypass }) => bypass === BYPASS)).toBe(true)
    expect(JSON.stringify(evidence)).not.toContain(BYPASS)
  })

  it('reports a web origin the preview does not list as not executed, never a pass', async () => {
    const preview = await realtimeTarget()
    const evidence = await runHandshakeProbe({
      apiBaseUrl: preview.apiBaseUrl,
      webOrigin: 'https://branch-web-preview.example',
    })
    expect(evidence.claims.handshake).toMatchObject({ status: 'pass' })
    expect(evidence.claims.webOriginAllowed).toMatchObject({
      status: 'not-executed',
      reason: expect.stringMatching(/HTTP_CORS_ORIGIN does not list/) as unknown,
    })
  })

  it('fails the Origin rule when a foreign Origin reaches authorization', async () => {
    const preview = await realtimeTarget({ enforceOrigin: false })
    const evidence = await runHandshakeProbe({ apiBaseUrl: preview.apiBaseUrl })
    expect(evidence.claims.handshake).toMatchObject({ status: 'pass' })
    expect(evidence.claims.foreignOriginRefused).toMatchObject({
      status: 'fail',
      namespace: { control: { status: 'denied' } },
    })
  })

  it('fails when the hosted handler stays unavailable after every attempt', async () => {
    const preview = await realtimeTarget({ coldHandshakes: Number.POSITIVE_INFINITY })
    const evidence = await runHandshakeProbe({ apiBaseUrl: preview.apiBaseUrl })
    expect(evidence.claims.handshake).toMatchObject({
      status: 'fail',
      attempts: 3,
      namespace: { control: { status: 'unavailable' } },
    })
    expect(evidence.claims.foreignOriginRefused).toMatchObject({ status: 'fail' })
    expect(evidence.claims.webOriginAllowed).toBeUndefined()
  }, 20_000)

  it('opens no socket when health reports production', async () => {
    const production = await target('production')
    const evidence = await runHandshakeProbe({ apiBaseUrl: production.apiBaseUrl })
    expect(production.requests).toEqual(['GET /api/health'])
    expect(production.upgrades()).toBe(0)
    expect(Object.keys(evidence.claims)).toEqual(['environment'])
  })
})
