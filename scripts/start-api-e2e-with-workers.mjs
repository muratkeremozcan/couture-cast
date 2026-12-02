import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { config as loadEnv } from 'dotenv'
import { applyLocalE2eDatabaseUrl, isLocalTestRun } from './local-e2e-database.mjs'
import { isLoopbackUrl, loadLauncherEnv, rootEnvFiles } from './lib/caller-owned-env.mjs'
import {
  e2eStackLauncherPath,
  e2eStackRecordPath,
  removeE2eStackRecordIfOwned,
  writeE2eStackRecord,
} from './e2e-stack-pid.mjs'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const startWeb = process.argv.includes('--with-web')
const apiBaseUrl = process.env.API_BASE_URL || 'http://127.0.0.1:4000'
const webBaseUrl = process.env.WEB_E2E_BASE_URL || 'http://127.0.0.1:3005'
const webUrl = new URL(webBaseUrl)

function refuse(message) {
  console.error(`[start-api-e2e-with-workers] ${message}`)
  process.exit(1)
}

// What a run's community screening result is worth is a property of the whole
// run, so it is chosen once, by name, and the screener selector is derived from
// it. Letting a caller set both would let them disagree, and a disagreement here
// files a fixture verdict under a real-model label with nothing in the run's own
// output to say which one won.
//
// A selector the community runtime has not implemented yet makes the community
// worker exit before readiness with `Unsupported COMMUNITY_NSFW_SCREENER value:
// <x>` on its own stderr, forwarded below and then reported as a startup
// failure. Leave it that way: a fallback to the fixture is what this whole
// mechanism exists to prevent.
const REAL_MODEL_MODE = 'real-model'
const SCREENER_BY_EVIDENCE_MODE = new Map([
  ['fixture', 'fixture'],
  [REAL_MODEL_MODE, 'tensorflow'],
])

const evidenceMode =
  (process.env.COMMUNITY_SCREENING_EVIDENCE_MODE ?? '').trim().toLowerCase() || 'fixture'
const screenerSelector = SCREENER_BY_EVIDENCE_MODE.get(evidenceMode)
if (!screenerSelector) {
  refuse(
    `Unsupported COMMUNITY_SCREENING_EVIDENCE_MODE value: ${evidenceMode}. Expected one of: ${[...SCREENER_BY_EVIDENCE_MODE.keys()].join(', ')}. An unknown mode is refused here because falling back to the fixture would hand back a cleared-every-image run under whatever label the caller meant to ask for.`
  )
}

// A hand-set selector is a second claim about the run. Refusing is the only
// answer that cannot silently discard one of the two claims.
const callerScreener = (process.env.COMMUNITY_NSFW_SCREENER ?? '').trim()
if (callerScreener && callerScreener !== screenerSelector) {
  refuse(
    `COMMUNITY_NSFW_SCREENER=${callerScreener} contradicts COMMUNITY_SCREENING_EVIDENCE_MODE=${evidenceMode}, which selects ${screenerSelector}. Set the evidence mode alone; the screener follows from it.`
  )
}

const screeningEvidenceNote =
  evidenceMode === REAL_MODEL_MODE
    ? 'verdicts come from the pinned ADR-013 model'
    : 'the fixture clears every image without looking at the bytes, so a pass proves nothing about image safety'

const env = {
  ...process.env,
  NODE_ENV: 'test',
  TEST_ENV: 'local',
  COMMUNITY_FLAG_FIXTURE_MODE: 'true',
  // An idle maintenance sweep rechecks every 30 s here instead of production's five minutes, so a
  // journey that ages an erasure request sees the real sweep finish it inside its wait. The worker
  // takes it only with NODE_ENV=test, so both are launcher-owned (LAUNCHER_CALLER_OWNED_KEYS) and
  // survive `.env.local` here and in every child's load-env.ts.
  COMMUNITY_MAINTENANCE_IDLE_CAP_MS: '30000',
  NEXT_PUBLIC_E2E_AUTH: 'true',
  NEXT_PUBLIC_REALTIME_URL: process.env.API_BASE_URL ?? 'http://127.0.0.1:4000',
  GARMENT_TAGGING_ENGINE: 'fixture',
  // What the default `fixture` evidence mode buys:
  // Story 6.1: without this the ADR-013 NSFW model is absent, every post fails
  // closed to `flagged`, and the published path — the story's central
  // acceptance criterion — cannot be exercised at any tier. The fixture clears
  // every image and proves nothing about image safety; it is refused outside a
  // test environment by both the selector and the fixture's own constructor.
  COMMUNITY_NSFW_SCREENER: screenerSelector,
  PORT: process.env.PORT || '4000',
  API_BASE_URL: apiBaseUrl,
  HTTP_CORS_ORIGIN: process.env.HTTP_CORS_ORIGIN || webBaseUrl,
}

// Load the same root env files apps/api's own `load-env.ts` loads, into this
// script's `env` rather than `process.env`: every child this orchestrator
// spawns (`db:seed`, the API process, the worker process) gets the identical,
// explicit `DATABASE_URL` this way, instead of each relying on its own
// resolution. That assumption held for the API and worker processes (they
// both import `load-env.ts` at bootstrap) but not for `npm run db:seed`:
// `prisma db seed` has no such loader, so with no `DATABASE_URL` here it fell
// through to Prisma's own default `.env` auto-load, which resolves relative to
// its CWD to `packages/db/.env` -- a second, unrelated local Postgres some
// contributors keep for standalone `prisma studio`/`migrate dev` work, not the
// Supabase-style 127.0.0.1:54322 instance this whole stack runs against. The
// seed step ran, reported success, and silently left the real target database
// on stale fixture data (feature flags included) with nothing in this script's
// own output to suggest why.
// This launcher always runs TEST_ENV=local, so no deployed environment's file is loaded
// (`rootEnvFiles`): `.env.preview` credentials once sent the stack's RevenueCat calls to the real API.
const launcherEnvFiles = rootEnvFiles(env)
const shouldForceLocalEnv = (env.TEST_ENV ?? '').toLowerCase() === 'local'

// Three things a caller may already have decided must survive the `.env.local`
// override below, all for the same reason: a file default is not allowed to
// second-guess a deliberate, already-made choice.
//
// `POSTHOG_API_KEY: ''` is a deliberate disable, mirroring the same guard
// `load-env.ts` needs: `.env.local` commonly carries a real key for local
// manual dev, and the override would otherwise silently win back over this
// run's explicit choice to keep feature-flag reads on the deterministic
// seeded/cached fallback rather than live PostHog.
//
// A non-empty `DATABASE_URL` a caller already set is the same class of
// problem for the opposite reason: `applyLocalE2eDatabaseUrl` below documents
// "an explicit DATABASE_URL always wins", and before this env-loading block
// existed that was true by construction (nothing here touched it). The
// override would otherwise silently break that contract whenever `.env.local`
// also defines one, which it normally does.
//
// `COMMUNITY_NSFW_SCREENER` is the same class again with the highest cost of
// getting it wrong: a `.env.local` that defined it would relabel a real-model
// evidence run as a fixture one, and every artifact the run produced would
// carry the wrong claim. No env file in this repository defines it today.
// `apps/api/src/load-env.ts` repeats the same `.env.local` override inside
// every child spawned below, so the keys kept here travel to the children in
// `E2E_CALLER_OWNED_ENV_KEYS` and load-env keeps them too. Before that, an
// explicit isolated `DATABASE_URL` reached the launcher's seed step while the
// API and workers it spawned wrote to whatever `.env.local` named.
//
// The inherited loopback stack joins too (`inheritedLocalStackEnv`): a loopback
// `REDIS_URL`, `SUPABASE_URL` with its keys, so an isolated local stack is
// honoured while a remote URL inherited from the shell still loses to
// `.env.local`, which is what the override exists for. The Playwright runner
// above this script applies the same rule, so its workers agree with it.
loadLauncherEnv(env, () => {
  for (const file of launcherEnvFiles) {
    const fullPath = path.join(repoRoot, file)
    if (!existsSync(fullPath)) continue

    loadEnv({
      path: fullPath,
      override: shouldForceLocalEnv && file === '.env.local',
      processEnv: env,
      quiet: true,
    })
  }
})

// Story 6.12: the live SLA sweep sends real alerts during a local run, so this launcher owns the
// webhook. It always points at the Playwright capture server, and joining the caller-owned keys
// keeps a real URL in `.env.local` from winning inside the children.
const OPS_CAPTURE_PORT = env.MODERATION_OPS_CAPTURE_PORT || '4319'
env.MODERATION_OPS_WEBHOOK_URL = `http://127.0.0.1:${OPS_CAPTURE_PORT}/webhook`
env.E2E_CALLER_OWNED_ENV_KEYS = [
  ...(env.E2E_CALLER_OWNED_ENV_KEYS ?? '').split(',').filter(Boolean),
  'MODERATION_OPS_WEBHOOK_URL',
].join(',')

// Story 1.2b: this stack must never reach a live weather provider. An origin
// from the shell, `.env.local` or `.env` that is not loopback is refused here,
// before anything is built or started, because the API honours the override
// outside production and would send real geocoding and forecast calls there.
const WEATHER_ORIGIN_KEYS = ['OPENWEATHER_API_ORIGIN', 'WEATHERAPI_API_ORIGIN']
for (const key of WEATHER_ORIGIN_KEYS) {
  if (env[key] && !isLoopbackUrl(env[key])) {
    refuse(
      `${key}=${env[key]} is not a loopback origin. The E2E stack only talks to the local weather provider double; unset it, or point it at a double on 127.0.0.1.`
    )
  }
}

// `.env.local` may override this script's own `TEST_ENV` above (`NODE_ENV` is
// launcher-owned and stays `test`), so which environment the stack will declare
// itself to be is settled only here.
// `isLocalTestRun` is the predicate `allowsTestOnlySecrets()` and
// `allowsCommerceSeeding()` both ask, so failing it means the fixture tagging
// engine, the fixture screener and the commerce seed all refuse to run. A
// real-model evidence run that fails it is pointed at an environment it has no
// business collecting evidence from, and refusing here is before the seed step
// writes anything there.
if (evidenceMode === REAL_MODEL_MODE && !isLocalTestRun(env)) {
  refuse(
    `COMMUNITY_SCREENING_EVIDENCE_MODE=${REAL_MODEL_MODE} requires NODE_ENV=test or TEST_ENV=local. Resolved NODE_ENV=${env.NODE_ENV}, TEST_ENV=${env.TEST_ENV} after loading ${launcherEnvFiles.join(', ')}.`
  )
}

console.log(
  `[start-api-e2e-with-workers] Community screening path: ${evidenceMode} (COMMUNITY_NSFW_SCREENER=${env.COMMUNITY_NSFW_SCREENER}); ${screeningEvidenceNote}`
)

// A fresh clone or a new git worktree has no repo-level env file yet, so the
// loop above fills nothing in. Only then does the local default apply, same
// gap-filler role `prisma-migrate-deploy.mjs` gives it. An explicit
// `DATABASE_URL`, as CI supplies, still always wins: `applyLocalE2eDatabaseUrl`
// declines whenever one is already set.
if (applyLocalE2eDatabaseUrl(env, { repoRootToScan: repoRoot })) {
  console.log(
    `[start-api-e2e-with-workers] No DATABASE_URL set; using the local end-to-end default ${env.DATABASE_URL}`
  )
}

const processes = []
let shuttingDown = false

function waitForExit(child) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    child.once('exit', resolve)
    child.once('error', resolve)
  })
}

async function shutdown(code = 0) {
  if (shuttingDown) return
  shuttingDown = true
  for (const proc of processes) {
    if (proc && proc.exitCode === null && proc.signalCode === null) {
      proc.kill('SIGTERM')
    }
  }
  await Promise.race([
    Promise.all(processes.map(waitForExit)),
    new Promise((resolve) => setTimeout(resolve, 5_000)),
  ])
  const remaining = processes.filter(
    (proc) => proc.exitCode === null && proc.signalCode === null
  )
  for (const proc of remaining) proc.kill('SIGKILL')
  await Promise.all(remaining.map(waitForExit))
  process.exit(code)
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => void shutdown(0))
}

// Playwright runs globalTeardown before it stops this web server, and the local
// teardown resets the database. The stack's workers would keep polling tables
// the reset just dropped, so the teardown stops this process first, through the
// ownership record written here. The record is keyed by this checkout and web
// port, so another checkout's or another port's run never reads it, and it is
// removed on exit only while it still carries this run's token. It also records
// this process's OS start time and absolute launcher path, which the teardown
// re-reads from the live process before it signals (CX8b). See
// playwright/global-teardown.ts.
const stackRecordPath = e2eStackRecordPath(repoRoot, webUrl.port || '3005')
const stackRecord = writeE2eStackRecord(stackRecordPath, {
  launcherPath: e2eStackLauncherPath(repoRoot),
})
if (stackRecord) {
  process.once('exit', () =>
    removeE2eStackRecordIfOwned(stackRecordPath, stackRecord.token)
  )
} else {
  console.warn(
    `[start-api-e2e-with-workers] Started without the absolute script path ${e2eStackLauncherPath(repoRoot)} on the command line, so no ownership record was written and the Playwright teardown cannot stop this stack before it resets the database. Start it as node ${e2eStackLauncherPath(repoRoot)} to get one.`
  )
}

async function runPreparation(command, args) {
  const child = spawn(command, args, {
    cwd: repoRoot,
    env,
    stdio: 'inherit',
  })
  const exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('exit', (code) => resolve(code ?? 1))
  })
  if (exitCode !== 0) {
    throw new Error(`${command} ${args.join(' ')} exited with code ${exitCode}`)
  }
}

async function waitForUrl(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let lastError

  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.ok) {
        return
      }
      lastError = new Error(`${url} returned ${response.status}`)
    } catch (error) {
      lastError = error
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  throw new Error(`Timed out waiting for ${url}`, { cause: lastError })
}

function startManagedProcess(command, args, processEnv = env, cwd = repoRoot, readyText) {
  const child = spawn(command, args, {
    cwd,
    env: processEnv,
    stdio: readyText ? ['inherit', 'pipe', 'pipe'] : 'inherit',
  })
  let resolveReady
  let rejectReady
  let readinessObserved = !readyText
  let readinessOutput = ''
  let readinessTimer
  const ready = readyText
    ? new Promise((resolve, reject) => {
        resolveReady = resolve
        rejectReady = reject
        readinessTimer = setTimeout(
          () =>
            reject(new Error(`Timed out waiting for process readiness: ${readyText}`)),
          60_000
        )
      })
    : Promise.resolve()
  const forwardOutput = (stream, destination) => {
    stream?.on('data', (chunk) => {
      destination.write(chunk)
      readinessOutput = `${readinessOutput}${chunk.toString()}`.slice(-4096)
      if (readyText && readinessOutput.includes(readyText)) {
        readinessObserved = true
        clearTimeout(readinessTimer)
        resolveReady?.()
      }
    })
  }
  forwardOutput(child.stdout, process.stdout)
  forwardOutput(child.stderr, process.stderr)
  child.once('error', (error) => {
    clearTimeout(readinessTimer)
    rejectReady?.(error)
    console.error(`[start-api-e2e-with-workers] Failed to spawn ${command}:`, error)
    void shutdown(1)
  })
  child.once('exit', (code) => {
    if (readyText && !readinessObserved) {
      clearTimeout(readinessTimer)
      rejectReady?.(new Error(`${command} exited before readiness with code ${code}`))
    }
  })
  processes.push(child)
  return { child, ready }
}

async function isUrlHealthy(url) {
  try {
    return (await fetch(url)).ok
  } catch {
    return false
  }
}

/**
 * Story 1.2b: city search and the save-time forecast reach a local deterministic
 * double, never a live provider. The API honours the origin overrides only
 * outside production, and both lanes run with TEST_ENV=local. A caller that set
 * its own loopback origins keeps them (non-loopback origins were refused at
 * startup). When this launcher starts the double it also replaces both keys
 * with a dummy, so a call that still went astray could not authenticate with
 * a real key from `.env.local`. The four values join the caller-owned keys, or
 * `apps/api/src/load-env.ts` would put the `.env.local` keys back in every child.
 */
async function startWeatherProviderDouble() {
  if (env.OPENWEATHER_API_ORIGIN && env.WEATHERAPI_API_ORIGIN) {
    console.log(
      `[start-api-e2e-with-workers] Weather providers already point at ${env.OPENWEATHER_API_ORIGIN} and ${env.WEATHERAPI_API_ORIGIN}.`
    )
    return
  }
  const port = env.E2E_WEATHER_DOUBLE_PORT || '4010'
  const origin = `http://127.0.0.1:${port}`
  const { ready } = startManagedProcess(
    'node',
    ['scripts/weather-provider-double.mjs', '--port', port],
    env,
    repoRoot,
    '"event":"ready"'
  )
  await ready
  env.OPENWEATHER_API_ORIGIN = origin
  env.WEATHERAPI_API_ORIGIN = origin
  env.OPENWEATHER_API_KEY = 'e2e-weather-double-key'
  env.WEATHERAPI_API_KEY = 'e2e-weather-double-key'
  env.E2E_CALLER_OWNED_ENV_KEYS = [
    ...new Set([
      ...env.E2E_CALLER_OWNED_ENV_KEYS.split(',').filter(Boolean),
      ...WEATHER_ORIGIN_KEYS,
      'OPENWEATHER_API_KEY',
      'WEATHERAPI_API_KEY',
    ]),
  ].join(',')
  console.log(
    `[start-api-e2e-with-workers] Weather provider double listening at ${origin}`
  )
}

async function main() {
  // Before anything that can send an alert, so no alert of this run meets a closed port.
  const { ready: opsCaptureReady } = startManagedProcess(
    'node',
    ['playwright/support/moderation-ops-capture.mjs'],
    { ...env, MODERATION_OPS_CAPTURE_PORT: OPS_CAPTURE_PORT },
    repoRoot,
    'moderation_ops_capture_ready'
  )
  await opsCaptureReady

  console.log('[start-api-e2e-with-workers] Preparing database and application builds...')
  const reuseExistingWeb =
    startWeb &&
    process.env.REUSE_EXISTING_WEB_SERVER === 'true' &&
    (await isUrlHealthy(webBaseUrl))
  await runPreparation('npm', ['run', 'db:generate'])
  await runPreparation('node', ['scripts/prisma-migrate-deploy.mjs'])

  /*
   * Migrations create the schema and no rows, so a database that has never been
   * seeded starts this stack perfectly and then fails any spec that reads a
   * fixture. Story 5.1's affiliate specs are the sharp example: the sample
   * partner catalog and the `commerce_affiliate_enabled` flag row only exist
   * after a seed, and without them the suite reports "no offer was eligible",
   * which reads as a product bug rather than an empty table.
   *
   * Safe to run every time, and safe to run against a database someone else is
   * using: every seed in `packages/db/prisma/seeds` is an upsert and none of
   * them delete. This is emphatically NOT `db:reset`, which drops the database
   * and is reserved for the Playwright teardown and for CI.
   */
  if (process.env.SKIP_E2E_SEED === 'true') {
    console.log(
      '[start-api-e2e-with-workers] SKIP_E2E_SEED=true; leaving fixture data as it is.'
    )
  } else {
    console.log('[start-api-e2e-with-workers] Applying idempotent seed fixtures...')
    await runPreparation('npm', ['run', 'db:seed'])
  }
  if (startWeb) {
    if (process.env.PLAYWRIGHT_SHARED_DEPS_PREPARED !== 'true') {
      await runPreparation('npm', ['run', 'prepare:playwright'])
    }
    await runPreparation('npm', ['run', 'build:e2e', '--workspace', 'api'])
    if (!reuseExistingWeb) {
      await runPreparation('npm', ['run', 'build:e2e', '--workspace', 'web'])
    }
  } else {
    await runPreparation('npm', ['run', 'build', '--workspace', 'api'])
  }

  await startWeatherProviderDouble()

  console.log(
    `[start-api-e2e-with-workers] Starting API, Wardrobe Worker and Community Worker with fixture garment tagging and ${evidenceMode} community screening...`
  )

  const { child: apiProcess } = startManagedProcess('node', ['apps/api/dist/src/main.js'])

  const { child: workerProcess, ready: workerReady } = startManagedProcess(
    'node',
    ['apps/api/dist/src/workers/wardrobe.bootstrap.js'],
    env,
    repoRoot,
    'Dedicated wardrobe worker started'
  )

  /*
   * Story 6.1: without this process nothing consumes `community-moderation`, so
   * a post published through the real API sits at `pending_review` forever and
   * the community loop cannot be exercised end to end — by a Playwright spec or
   * by anyone running the app locally.
   *
   * `community.bootstrap.js` rather than `bootstrap.js`, which also runs the
   * community pipeline in production: that process starts weather ingestion and
   * registers its refresh scheduler, so booting it here would make live calls to
   * a weather provider on a timer from a test stack. The two share one
   * composition (`createCommunityWorkerRuntime`) so they cannot drift, and they
   * subscribe to disjoint queue names so neither steals the other's jobs.
   */
  const { child: communityWorkerProcess, ready: communityWorkerReady } =
    startManagedProcess(
      'node',
      ['apps/api/dist/src/workers/community.bootstrap.js'],
      env,
      repoRoot,
      'Dedicated community worker started'
    )

  apiProcess.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`[start-api-e2e-with-workers] API process exited with code ${code}`)
      void shutdown(code ?? 1)
    }
  })

  workerProcess.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(
        `[start-api-e2e-with-workers] Wardrobe worker process exited with code ${code}`
      )
      void shutdown(code ?? 1)
    }
  })

  communityWorkerProcess.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(
        `[start-api-e2e-with-workers] Community worker process exited with code ${code}`
      )
      void shutdown(code ?? 1)
    }
  })

  // Awaited on both paths, not just the web one: an unawaited readiness promise
  // that rejects on its own timeout is an unhandled rejection, and a stack that
  // reports itself up before its workers are consuming is how a spec ends up
  // waiting on a post that nothing is screening.
  await Promise.all([
    waitForUrl(new URL('/api/health', apiBaseUrl).toString(), 30_000),
    workerReady,
    communityWorkerReady,
  ])

  if (startWeb) {
    if (reuseExistingWeb) {
      console.log(
        `[start-api-e2e-with-workers] Reusing existing Web server at ${webBaseUrl}`
      )
      return
    }
    const { child: webProcess } = startManagedProcess(
      'node',
      [
        path.join(repoRoot, 'node_modules/next/dist/bin/next'),
        'start',
        '--hostname',
        webUrl.hostname,
        '--port',
        webUrl.port || '3005',
      ],
      {
        ...env,
        API_BASE_URL: apiBaseUrl,
        POSTHOG_API_KEY: process.env.POSTHOG_API_KEY || '',
        COMMUNITY_FLAG_FIXTURE_MODE: 'true',
        NEXT_PUBLIC_E2E_AUTH: 'true',
        NEXT_PUBLIC_REALTIME_URL: process.env.API_BASE_URL ?? 'http://127.0.0.1:4000',
      },
      path.join(repoRoot, 'apps/web')
    )

    webProcess.on('exit', (code) => {
      if (!shuttingDown) {
        console.error(`[start-api-e2e-with-workers] Web process exited with code ${code}`)
        void shutdown(code ?? 1)
      }
    })
  }
}

void main().catch((error) => {
  console.error('[start-api-e2e-with-workers] Startup failed:', error)
  void shutdown(1)
})
