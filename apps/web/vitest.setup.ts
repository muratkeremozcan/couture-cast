import { delayHandler } from './src/test-utils/msw/runtime'
import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import type { RequestHandler } from 'msw'
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest'
import './src/app/globals.css'

// pr-checks' unit-tests-year-ahead job moves the real clock through scripts/ci/real-clock-offset.mjs.
// A worker that did not load it would pass on today's clock, so the run stops instead.
if (
  Number(process.env.REAL_CLOCK_OFFSET_DAYS ?? 0) !== 0 &&
  !(Date as unknown as Record<symbol, unknown>)[
    Symbol.for('couture-cast.real-clock-offset-days')
  ]
) {
  throw new Error('REAL_CLOCK_OFFSET_DAYS is set but this worker runs on the real clock.')
}

type MswController = {
  use: (...handlers: RequestHandler[]) => void
  resetHandlers: () => void
  stop: () => void
}

let mockServer: MswController | null = null

function onUnhandledApiRequest(request: { method: string; url: string }) {
  const url = new URL(request.url)
  if (url.pathname.startsWith('/api/')) {
    throw new Error(
      `[MSW] Unhandled API request in tests: ${request.method} ${url.pathname}`
    )
  }
}

function shouldUseBrowserWorker() {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator
}

beforeEach(() => {
  cleanup()
  mockServer?.use(...delayHandler())
})

afterEach(() => {
  mockServer?.resetHandlers()
})

beforeAll(async () => {
  if (shouldUseBrowserWorker()) {
    const { worker } = await import('./src/test-utils/msw/browser')

    await worker.start({
      serviceWorker: {
        url: '/mockServiceWorker.js',
      },
      quiet: true,
      onUnhandledRequest: onUnhandledApiRequest,
    })

    if ('serviceWorker' in navigator && !navigator.serviceWorker.controller) {
      let attempts = 0
      while (!navigator.serviceWorker.controller && attempts < 20) {
        await new Promise((resolve) => setTimeout(resolve, 100))
        attempts += 1
      }
    }

    mockServer = {
      use: (...handlers) => worker.use(...handlers),
      resetHandlers: () => worker.resetHandlers(),
      stop: () => worker.stop(),
    }
    globalThis.__MSW_RUNTIME_CONTROLLER__ = mockServer
    return
  }

  const { server } = await import('./src/test-utils/msw/server')
  server.listen({
    onUnhandledRequest: onUnhandledApiRequest,
  })
  mockServer = {
    use: (...handlers) => server.use(...handlers),
    resetHandlers: () => server.resetHandlers(),
    stop: () => server.close(),
  }
  globalThis.__MSW_RUNTIME_CONTROLLER__ = mockServer
})

afterAll(() => {
  // Story 6.15b (TEA): cleanup runs before each test, so a file's last test kept its tree
  // mounted, and a request answered after jsdom's teardown made React 19.2 schedule work
  // that read the gone `window` ("window is not defined" in the full run). Unmounting before
  // the MSW server stops ends that work while the environment still exists.
  cleanup()
  mockServer?.stop()
  mockServer = null
  globalThis.__MSW_RUNTIME_CONTROLLER__ = undefined
})

/**
 * Pin the browser language for the whole suite.
 *
 * Web locale resolution falls back to `navigator.languages`, so any test that
 * asserts user-visible copy would otherwise depend on the ambient locale of the
 * machine or CI image running it. Pinning removes that non-determinism; locale
 * resolution itself is covered explicitly in the i18n parity spec.
 */
Object.defineProperty(window.navigator, 'languages', {
  configurable: true,
  get: () => ['en-US'],
})
Object.defineProperty(window.navigator, 'language', {
  configurable: true,
  get: () => 'en-US',
})
