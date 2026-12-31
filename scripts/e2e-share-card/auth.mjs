import fs from 'node:fs'
import path from 'node:path'
import { startAuthProxy } from '../e2e-real-session/auth-proxy.mjs'
import { fixtureRequestKind } from '../ci/native-supabase-gateway.mjs'
import {
  STORY68_AUTH_PROXY_PORT,
  story68PublicFixture,
  story68RuntimePublicBuildEnv,
} from '../lib/story68-public-build-env.mjs'
import {
  AUTH_STARTUP_FAILURE_FILE,
  recordAuthStartupFailure,
} from './auth-startup-failure.mjs'

const directory = path.resolve(
  process.env.CC68_HARNESS_DIR ?? '_bmad-output/test-artifacts/story-6-8/runtime'
)
fs.rmSync(path.join(directory, AUTH_STARTUP_FAILURE_FILE), { force: true })
let proxy
try {
  const env = JSON.parse(fs.readFileSync(path.join(directory, 'owned-env.json'), 'utf8'))
  const fixture = story68PublicFixture(process.env)
  const publicEnv = story68RuntimePublicBuildEnv(process.env, env.SUPABASE_ANON_KEY)
  proxy = await startAuthProxy({
    directory,
    supabaseUrl: env.SUPABASE_URL,
    serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
    webOrigin: 'http://127.0.0.1:3088',
    // Written by prepare.mjs; a run beside another one listens on its own host port.
    port: Number(process.env.CC68_AUTH_PROXY_PORT ?? STORY68_AUTH_PROXY_PORT),
    // Every code of a Mobilewright run, for the scan of its reports. The proxy's own file for an
    // address holds only the newest one.
    ...(process.env.CC68_MEMBERS === 'per-test' && {
      onIssued: (code) =>
        fs.appendFileSync(path.join(directory, 'issued-codes.jsonl'), `"${code}"\n`, {
          mode: 0o600,
        }),
    }),
    ...(fixture
      ? {
          // The OTP intercept uses the Auth Admin API and must enforce the same admission.
          admitFixtureOtp: (headers) =>
            fixtureRequestKind(headers, publicEnv.EXPO_PUBLIC_SUPABASE_ANON_KEY) ===
            'anonymous',
        }
      : {}),
  })
} catch (error) {
  // The log stays private; this record names the failure for web.mjs and the job log.
  recordAuthStartupFailure(directory, error)
  throw error
}
console.log(
  JSON.stringify({ status: 'ready', proxyUrl: proxy.proxyUrl, pid: process.pid })
)
let stopping = false
const stop = async () => {
  if (stopping) return
  stopping = true
  await proxy.close()
  process.exit(0)
}
process.once('SIGINT', () => void stop())
process.once('SIGTERM', () => void stop())
