import path from 'node:path'
import merge from 'lodash.merge'
import { defineConfig } from '@playwright/test'
import { baseConfig } from './base.config'
import { resolveEnvironmentConfig } from './environments'
import { VERCEL_BYPASS_STATE_PATH } from '../global-setup-vercel-bypass'
import { DEPLOYED_SMOKE_GREP } from './deployed-smoke'

const environment = resolveEnvironmentConfig('preview')

// A trace records every cookie and header a request carries. The bypass cookie
// global setup mints is a credential for the protected deployment, and the request
// fixture sends the Supabase service-role key. Runs that hold either keep
// screenshots and video and record no trace.
const holdsCredential = Boolean(
  process.env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
)

export default defineConfig(
  merge({}, baseConfig, {
    globalSetup: path.resolve(__dirname, '..', 'global-setup-vercel-bypass.ts'),
    // Story 1.2b: specs tagged @local-lane write locations and need the local
    // weather provider double, so the preview run never selects them.
    grepInvert: /@local-lane/,
    // Deployed runs spend Vercel CDN requests, so they run only the @deployed-smoke subset;
    // the local lane runs the full suite. See ./deployed-smoke.ts.
    grep: DEPLOYED_SMOKE_GREP,
    use: {
      baseURL: environment.webBaseUrl,
      // Vercel bypass cookies minted by global setup; see that file for why
      // the secret itself must not be sent from tests.
      storageState: VERCEL_BYPASS_STATE_PATH,
      ...(holdsCredential ? { trace: 'off' as const } : {}),
    },
    metadata: {
      environment: environment.name,
      baseUrl: environment.webBaseUrl,
      apiBaseUrl: environment.apiBaseUrl,
      healthEndpoint: new URL('/api/health', environment.webBaseUrl).toString(),
    },
  })
)
