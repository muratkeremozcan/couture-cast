import { createServer } from 'node:http'
import type { Page, Request } from '@playwright/test'
import { fixtureOwner } from './shell-fixtures'

export type ResponseHold = 'headers' | 'body'

/** A real HTTP response that stays open until Chromium closes it. */
export async function holdIdeasResponse(
  hold: ResponseHold,
  memberId: string,
  webOrigin: string
) {
  let receivedAt: number | null = null
  let closedAt: number | null = null
  const server = createServer((request, response) => {
    if (
      request.method !== 'GET' ||
      fixtureOwner(request.headers.authorization) !== memberId
    ) {
      response.writeHead(403).end()
      return
    }
    receivedAt = performance.now()
    response.once('close', () => {
      closedAt = performance.now()
    })
    if (hold === 'body') {
      response.writeHead(200, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': webOrigin,
        'Access-Control-Allow-Credentials': 'true',
      })
      response.write('{"data":')
    }
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('Loopback listener missing')

  return {
    origin: `http://127.0.0.1:${address.port}`,
    received: () => receivedAt !== null,
    closed: () => closedAt !== null,
    lifetimeMs: () =>
      receivedAt === null || closedAt === null ? null : Math.round(closedAt - receivedAt),
    close: () => {
      server.close()
      server.closeAllConnections()
    },
  }
}

export async function observeIdeasRequest(
  page: Page,
  path: string,
  pending: () => number
) {
  let startedAt: number | null = null
  let terminal: {
    event: 'finished' | 'failed'
    lifetimeMs: number
    pending: number
  } | null = null
  let receivedHeaders = false
  let requestUnderTest: Request | undefined
  page.on('request', (request) => {
    if (request.method() !== 'GET' || new URL(request.url()).pathname !== path) return
    requestUnderTest = request
    startedAt = performance.now()
  })
  page.on('response', (response) => {
    if (response.request() === requestUnderTest) receivedHeaders = true
  })
  const recordTerminal = (request: Request, event: 'finished' | 'failed') => {
    if (request !== requestUnderTest || startedAt === null) return
    terminal = {
      event,
      lifetimeMs: Math.round(performance.now() - startedAt),
      pending: pending(),
    }
  }
  page.on('requestfinished', (request) => recordTerminal(request, 'finished'))
  page.on('requestfailed', (request) => recordTerminal(request, 'failed'))

  // Observe the SDK's signal. The browser still receives the original URL, init and signal.
  await page.addInitScript((pathname) => {
    const marks = { startedAt: null as number | null, abortedAt: null as number | null }
    Object.defineProperty(window, '__looksTransport', { value: marks })
    const fetch = window.fetch.bind(window)
    window.fetch = (input, init) => {
      const url = typeof input === 'string' || input instanceof URL ? input : input.url
      if (new URL(url, location.href).pathname === pathname) {
        marks.startedAt = performance.now()
        init?.signal?.addEventListener(
          'abort',
          () => {
            marks.abortedAt = performance.now()
          },
          { once: true }
        )
      }
      return fetch(input, init)
    }
  }, path)

  return {
    terminal: () => terminal,
    receivedHeaders: () => receivedHeaders,
    signalLifetimeMs: () =>
      page.evaluate(() => {
        const marks = (
          window as typeof window & {
            __looksTransport?: { startedAt: number | null; abortedAt: number | null }
          }
        ).__looksTransport
        if (!marks) return null
        const { startedAt, abortedAt } = marks
        return startedAt === null || abortedAt === null
          ? null
          : Math.round(abortedAt - startedAt)
      }),
  }
}
