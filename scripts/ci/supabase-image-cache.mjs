// The Actions cache key of the local Supabase image set, for start-local-supabase and
// preload-supabase-images alike. It covers the Supabase CLI version, supabase/config.toml
// and the exclude list, so a hit holds every image the start needs. The CLI version comes
// from package-lock.json, so the key is known before the install: preload restores and
// loads the images while the dependencies install.
//
// Learning path Step 118: GitHub Actions cache budget.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
// Story CC-8.15: one image set for every job. Main held two 1.26 GB entries, one per exclude list
// (with and without Mailpit). The key now always names CANONICAL_EXCLUDE, the default list with
// Mailpit started, so a job that starts fewer services restores the same entry and loads a
// superset. Only a job that starts every canonical image may save it (`canonical=true`), and the
// action saves only on main (scripts/ci/cache-policy.mjs MAIN_ONLY).
import { appendFileSync, readFileSync, realpathSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** The services start-local-supabase skips by default: nothing a test reads, and Mailpit. */
export const DEFAULT_EXCLUDE =
  'realtime,studio,postgres-meta,logflare,vector,edge-runtime,supavisor,mailpit,imgproxy'
/** The exclude list of the one cached image set: the default with Mailpit started. */
export const CANONICAL_EXCLUDE =
  'realtime,studio,postgres-meta,logflare,vector,edge-runtime,supavisor,imgproxy'

const services = (list) =>
  new Set(
    String(list ?? '')
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean)
  )

/** True when a start with this exclude list starts every image of the canonical set. */
export function startsCanonicalSet(exclude) {
  const excluded = services(exclude)
  const canonical = services(CANONICAL_EXCLUDE)
  return (
    excluded.size === canonical.size && [...canonical].every((name) => excluded.has(name))
  )
}

/** True when the canonical set holds every image a start with this exclude list runs. */
export function canonicalSetCovers(exclude) {
  const excluded = services(exclude)
  return [...services(CANONICAL_EXCLUDE)].every((name) => excluded.has(name))
}

/** The supabase CLI version package-lock.json pins. */
export function cliVersionFromLock(lockText) {
  const version = JSON.parse(lockText).packages?.['node_modules/supabase']?.version
  if (!version) throw new Error('package-lock.json pins no supabase CLI')
  return version
}

/**
 * @param {{ runnerOs: string, runnerArch: string, cliVersion: string, configHash: string, exclude: string }} input
 *   configHash is GitHub's hashFiles('supabase/config.toml')
 */
export function supabaseImageCacheKey({
  runnerOs,
  runnerArch,
  cliVersion,
  configHash,
  exclude,
}) {
  if (!/^[0-9a-f]{16,}$/.test(configHash)) throw new Error('config hash required')
  const excludeHash = createHash('sha256').update(exclude).digest('hex').slice(0, 16)
  return `supabase-images-v2-${runnerOs}-${runnerArch}-cli${cliVersion}-config${configHash.slice(0, 16)}-exclude${excludeHash}`
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const env = process.env
  const exclude = env.EXCLUDE ?? ''
  const key = supabaseImageCacheKey({
    runnerOs: env.RUNNER_OS,
    runnerArch: env.RUNNER_ARCH,
    cliVersion: cliVersionFromLock(
      readFileSync(path.join(root, 'package-lock.json'), 'utf8')
    ),
    configHash: env.CONFIG_HASH ?? '',
    exclude: CANONICAL_EXCLUDE,
  })
  if (!canonicalSetCovers(exclude))
    console.log(
      `::warning::This start runs services outside the cached image set (exclude list ${exclude || 'empty'}); their images are pulled.`
    )
  appendFileSync(
    env.GITHUB_OUTPUT,
    `key=${key}\ndir=${path.join(env.RUNNER_TEMP, 'supabase-image-cache')}\ncanonical=${startsCanonicalSet(exclude)}\n`
  )
}
