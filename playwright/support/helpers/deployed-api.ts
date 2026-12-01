// Bare requests to a deployed API for the @deployed-smoke specs. Raw fetch on purpose: the merged
// `request` fixture (and apiRequest on top of it) adds the service-role header and a cookie jar,
// and a deployed check must carry nothing but what it names, follow no redirect, and so never
// write to or leak bytes toward a host it did not check.
import { readFileSync } from 'node:fs'
import type { TestInfo } from '@playwright/test'
import { VERCEL_BYPASS_STATE_PATH } from '../../global-setup-vercel-bypass'
import { expect } from '../fixtures/merged-fixtures'

/** The lane the project metadata names: `local`, `preview` or `prod`. */
export const environmentOf = (testInfo: TestInfo) =>
  testInfo.project.metadata?.environment as string | undefined

/**
 * The deployment-protection cookies global setup minted for this host, as a Cookie header.
 * Tests never hold the bypass secret itself (a trace would copy it); a protected preview takes
 * the cookie, and every other environment has none.
 */
function deploymentCookie(baseUrl: string): Record<string, string> {
  const { hostname } = new URL(baseUrl)
  let state: { cookies?: { name: string; value: string; domain: string }[] }
  try {
    state = JSON.parse(readFileSync(VERCEL_BYPASS_STATE_PATH, 'utf8')) as typeof state
  } catch {
    return {}
  }
  const cookies = (state.cookies ?? []).filter((cookie) => {
    const domain = cookie.domain.replace(/^\./, '')
    return hostname === domain || hostname.endsWith(`.${domain}`)
  })
  return cookies.length === 0
    ? {}
    : { cookie: cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ') }
}

/**
 * One request to the deployment with nothing inherited: no service-role header the merged
 * request fixture would add, no cookie jar beyond the deployment-protection cookie of a
 * protected preview, and no redirect followed, so the bytes and the writes cannot leave the
 * host that was checked.
 */
export function deployed(
  testInfo: TestInfo,
  baseUrl: string,
  pathname: string,
  init: { method: string; headers?: Record<string, string>; body?: unknown }
): Promise<Response> {
  return fetch(new URL(pathname, baseUrl), {
    method: init.method,
    headers: {
      ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(environmentOf(testInfo) === 'preview' ? deploymentCookie(baseUrl) : {}),
      ...init.headers,
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    redirect: 'error',
  })
}

/** The body as JSON when it parses, else as text, so a non-JSON answer still shows in a failure. */
export async function jsonOf(response: Response): Promise<unknown> {
  const text = await response.text()
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

/** Refuses to go on unless the API at `baseUrl` says it is the couturecast preview API. */
export async function expectPreviewApi(testInfo: TestInfo, baseUrl: string) {
  const health = await deployed(testInfo, baseUrl, '/api/health', { method: 'GET' })
  expect(health.status, 'API health').toBe(200)
  expect(await jsonOf(health), 'API identity').toMatchObject({
    service: 'couturecast-api',
    environment: 'preview',
  })
}
