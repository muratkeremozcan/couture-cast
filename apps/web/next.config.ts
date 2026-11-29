import type { NextConfig } from 'next'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { resolveGitMetadata } from './git-metadata'
import {
  PREVIEW_API_PROXY_ROUTE,
  previewApiProxyConfig,
} from './src/lib/preview-api-proxy'

const rootDir = path.resolve(__dirname, '../..')
const rootEnvFiles = [
  '.env.local',
  process.env.NODE_ENV === 'production' ? '.env.prod' : '.env.preview',
  '.env',
]

// Load root `.env*` files when present; CI-injected env vars always win.
// Parsed manually to avoid a runtime dotenv dependency in Vercel builds.
for (const file of rootEnvFiles) {
  const fullPath = path.join(rootDir, file)
  if (!existsSync(fullPath)) continue

  const content = readFileSync(fullPath, 'utf8')
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue

    const equalIndex = line.indexOf('=')
    if (equalIndex <= 0) continue

    const key = line.slice(0, equalIndex).trim()
    if (!key || process.env[key] !== undefined) continue

    let value = line.slice(equalIndex + 1).trim()
    const isWrappedWithDoubleQuotes =
      value.length >= 2 &&
      value.charCodeAt(0) === 34 &&
      value.charCodeAt(value.length - 1) === 34
    const isWrappedWithSingleQuotes =
      value.length >= 2 &&
      value.charCodeAt(0) === 39 &&
      value.charCodeAt(value.length - 1) === 39

    if (isWrappedWithDoubleQuotes || isWrappedWithSingleQuotes) {
      value = value.slice(1, -1)
    }

    process.env[key] = value
  }
}

const { gitSha: buildGitSha, gitBranch: buildGitBranch } = resolveGitMetadata()
const posthogKey = process.env.POSTHOG_API_KEY || ''
const posthogHost = process.env.POSTHOG_HOST || 'https://us.i.posthog.com'
const isProductionRuntime = process.env.NODE_ENV === 'production'
const apiProxyBaseUrl = isProductionRuntime
  ? process.env.PROD_API_BASE_URL ||
    process.env.VERCEL_API_BASE_URL ||
    process.env.VERCEL_API_BRANCH_URL ||
    process.env.API_BASE_URL ||
    process.env.PREVIEW_API_BASE_URL
  : process.env.API_BASE_URL ||
    process.env.PREVIEW_API_BASE_URL ||
    process.env.VERCEL_API_BASE_URL ||
    process.env.VERCEL_API_BRANCH_URL ||
    process.env.PROD_API_BASE_URL

const nextConfig: NextConfig = {
  // The real-session E2E harness (scripts/e2e-real-session/run.mjs) builds a
  // real-auth web into its own output so the fixture-auth build stays intact.
  distDir: process.env.WEB_NEXT_DIST_DIR || '.next',
  // tsconfig paths resolve these workspace packages to their TypeScript sources outside
  // apps/web. Next compiles out-of-directory sources for app routes, but the client
  // instrumentation entry (instrumentation-client.ts -> browser-analytics.ts) needs them
  // listed here or the production build fails to parse packages/api-client/src.
  transpilePackages: ['@couture/config', '@couture/utils', '@couture/api-client'],
  env: {
    BUILD_GIT_SHA: buildGitSha ?? '',
    BUILD_GIT_BRANCH: buildGitBranch ?? '',
    POSTHOG_API_KEY: posthogKey,
    POSTHOG_HOST: posthogHost,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  // Production analytics privacy: every response tells the browser to send only the
  // origin as Referer, so no request (our API, PostHog, a partner) learns a page's path
  // or query, such as a guardian invitation token. Nothing in the web app or the API
  // reads a same-origin Referer path.
  headers() {
    return Promise.resolve([
      {
        source: '/:path*',
        headers: [{ key: 'Referrer-Policy', value: 'strict-origin' }],
      },
      {
        source: '/share-card-model/blazeface-v1/:asset',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
    ])
  },
  // Story CC-7.12 D6, D11: Plan is a Looks segment and capsules are a Saved filter. The old
  // Home drawer deep link, the CC-7.11 Plan route and the capsules address open them; Next keeps
  // the source query, and Looks drops the legacy `planner` key.
  redirects() {
    return Promise.resolve([
      {
        source: '/',
        has: [{ type: 'query' as const, key: 'planner', value: '1' }],
        destination: '/looks?segment=plan',
        permanent: false,
      },
      { source: '/looks/plan', destination: '/looks?segment=plan', permanent: false },
      {
        source: '/wardrobe/capsules',
        destination: '/looks?segment=saved&filter=capsules',
        permanent: false,
      },
    ])
  },
  // /ingest is served by src/app/ingest/[...path]/route.ts, which forwards only the
  // headers PostHog needs. A rewrite would forward every browser header, Referer and
  // cookies included.
  rewrites() {
    const routes: NonNullable<Awaited<ReturnType<NonNullable<NextConfig['rewrites']>>>> =
      []

    // A protected preview API needs the bypass header a rewrite cannot add, so a configured
    // preview deployment goes through its own proxy route (src/lib/preview-api-proxy.ts).
    if (previewApiProxyConfig()) {
      routes.push({
        source: '/api/v1/:path*',
        destination: `${PREVIEW_API_PROXY_ROUTE}/:path*`,
      })
    } else if (apiProxyBaseUrl) {
      routes.push({
        source: '/api/v1/:path*',
        destination: `${apiProxyBaseUrl}/api/v1/:path*`,
      })
    }

    return Promise.resolve(routes)
  },
  // This is required to support PostHog trailing slash API requests
  skipTrailingSlashRedirect: true,
}

export default nextConfig
