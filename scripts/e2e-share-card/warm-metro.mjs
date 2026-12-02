#!/usr/bin/env node
/**
 * Builds the dev client's JavaScript bundle on the owned Metro before the first
 * native flow opens the app.
 *
 * Metro answers as soon as it listens, long before it can serve a bundle. On
 * the iOS lane the first flow taps "Open" and then waits for the dev client to
 * load the app, so a cold bundle build lands inside that flow's 120 s Maestro
 * budget (CI run 40640663514: the flow waited on the dev menu while Metro had
 * served no bundle). Asking for the exact bundle the dev client asks for moves
 * the build ahead of the flow: the response arrives only once it is built, and
 * Metro then serves the app's own request from its warm graph.
 *
 *   node scripts/e2e-share-card/warm-metro.mjs --platform ios [--url http://127.0.0.1:8089]
 */
import fs from 'node:fs'
import http from 'node:http'
import { fileURLToPath } from 'node:url'

const PLATFORMS = ['android', 'ios']

/**
 * The bundle URL in a dev-client manifest response, else the default entry
 * bundle, which is the app's `main` (expo-router/entry).
 *
 * @param {string} body
 * @param {string} baseUrl
 * @param {'android' | 'ios'} platform
 */
export function bundleUrlFromManifest(body, baseUrl, platform) {
  const fallback = new URL('/node_modules/expo-router/entry.bundle', baseUrl)
  fallback.search = new URLSearchParams({
    platform,
    dev: 'true',
    hot: 'false',
  }).toString()
  // A multipart answer carries the manifest as one JSON part.
  const json = body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1)
  try {
    const url = JSON.parse(json)?.launchAsset?.url
    if (typeof url === 'string' && new URL(url).origin === new URL(baseUrl).origin)
      return { url, source: 'manifest' }
  } catch {
    // Not a manifest: the fallback entry bundle is requested instead.
  }
  return { url: fallback.toString(), source: 'entry' }
}

/**
 * GET `url` over node:http with one deadline for the whole exchange, headers and body. Global
 * fetch (undici) also applies its own 300 s headers timeout, and Metro sends no headers until a
 * cold bundle is built, so a build past 300 s failed with `UND_ERR_HEADERS_TIMEOUT` however long
 * the caller allowed (Story 8.8, ios-story65 on a busy macOS runner).
 *
 * @param {string} url
 * @param {{ headers?: Record<string, string>, timeoutMs: number }} options
 * @returns {Promise<{ status: number, ok: boolean, body: Buffer }>}
 */
export function getWithin(url, { headers = {}, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const request = http.get(url, { headers }, (response) => {
      const chunks = []
      response.on('data', (chunk) => chunks.push(chunk))
      response.on('end', () => {
        clearTimeout(timer)
        const status = response.statusCode ?? 0
        resolve({
          status,
          ok: status >= 200 && status < 300,
          body: Buffer.concat(chunks),
        })
      })
      response.on('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
    })
    const timer = setTimeout(
      () => request.destroy(new Error(`metro_warm_timeout:${timeoutMs}ms`)),
      timeoutMs
    )
    request.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
  })
}

/**
 * @param {{ baseUrl: string, platform: 'android' | 'ios', timeoutMs?: number, manifestTimeoutMs?: number }} options
 */
export async function warmMetro({
  baseUrl,
  platform,
  timeoutMs = 600_000,
  manifestTimeoutMs = 60_000,
}) {
  if (!PLATFORMS.includes(platform)) throw new Error('warm_metro_platform_required')
  const started = Date.now()
  const manifest = await getWithin(baseUrl, {
    headers: {
      'expo-platform': platform,
      accept: 'application/expo+json, application/json',
    },
    timeoutMs: manifestTimeoutMs,
  })
  const { url, source } = bundleUrlFromManifest(
    manifest.body.toString('utf8'),
    baseUrl,
    platform
  )
  // Lazy bundling would leave dynamic imports to build during a flow (see story68-metro-env).
  const lazy = new URL(url).searchParams.get('lazy')
  if (lazy === 'true') throw new Error('metro_bundle_still_lazy')
  // Metro counts the build as served only once the body is drained, which getWithin does.
  const bundle = await getWithin(url, { timeoutMs })
  const bytes = bundle.body.byteLength
  if (!bundle.ok || bytes === 0)
    throw new Error(`metro_bundle_unavailable:${bundle.status}`)
  return { source, lazy, bytes, seconds: Math.round((Date.now() - started) / 100) / 10 }
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const args = process.argv.slice(2)
  const option = (name, fallback) => {
    const at = args.indexOf(`--${name}`)
    return at === -1 ? fallback : args[at + 1]
  }
  const result = await warmMetro({
    baseUrl: option('url', 'http://127.0.0.1:8089'),
    platform: /** @type {'android' | 'ios'} */ (option('platform', '')),
  })
  console.log(JSON.stringify({ metroWarm: result }))
}
