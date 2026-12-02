// Story 6.14 follow-up: keep the Actions cache under its 10 GB limit by removing what no job
// will read again, so GitHub's own eviction never pushes out a live key. On 2026-11-12 the
// cache held 10.28 GB: entries of merged pull requests and keys their lockfile or browser
// version had superseded, while the Supabase image and AVD caches every e2e shard reads sat
// one eviction away from a cold path.
//
// Learning path Step 118: GitHub Actions cache budget.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
// Story CC-8.15 (AC4): `--closed-pr <n>` runs when pull request n closes or merges and deletes
// every entry scoped to refs/pull/<n>/merge at once, logging the count and bytes freed. It lists
// only that ref, so main's entries and other pull requests' are never touched. An entry already
// gone (404) counts as deleted; a 403 fails with an ::error:: naming the permission.
//
//   node scripts/ci/prune-actions-cache.mjs                  daily: closed and idle entries
//   node scripts/ci/prune-actions-cache.mjs --closed-pr 348  one closed pull request's entries
import { execFileSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { GRADLE_WRITER, GRADLE_WRITERS, MAIN_ONLY, MAIN_REF } from './cache-families.mjs'

/** An entry no job has read for this long has been superseded by a newer key. */
export const STALE_AFTER_MS = 48 * 60 * 60 * 1000

/**
 * Keys a job hands to later jobs, which restore them with fail-on-cache-miss: the native
 * development clients of scripts/ci/native-build-cache.mjs. ios-build can find one a
 * prune has just listed as idle and skip its build, so deleting it fails both downstream
 * restores. These stay; GitHub's own 7-day eviction removes them once nothing reads them.
 */
export const PROTECTED_KEY_PREFIXES = ['cc68-native-']

/**
 * The job a setup-gradle home entry belongs to: `gradle-home-v1|<os>|<job>[<hash>]-<sha>`.
 * Story CC-8.15: only GRADLE_WRITERS save Gradle's cache on main. A home entry of any other job is
 * left from before, and every read-only job kept restoring its own and with it the dependency and
 * transform entries it names (6.3 GB on main, 2026-12-02). Once it goes, those jobs restore a
 * writer's entry and the old ones go unread. They go only once main holds the release writer's
 * own home entry, so a prune that runs before that writer's first save leaves Gradle's cache be.
 */
const gradleHomeJob = (key) => /^gradle-home-v1\|[^|]+\|([^[|]+)\[/.exec(key)?.[1] ?? null
const WRITER_JOBS = new Set(GRADLE_WRITERS.map((writer) => writer.cacheKeyJob))

/**
 * The group of an entry inside its key family: the key up to its first content hash (16 or more
 * hex characters), with an ISO week suffix dropped. One group holds the successive keys of one
 * cache, such as this and last week's WebKit packages, or the Gradle dependency entries.
 */
export const cacheGroup = (key) =>
  String(key)
    .replace(/-\d{4}-W\d{2}$/, '')
    .replace(/[0-9a-f]{16,}[\s\S]*$/, '')

/**
 * The newest main entry of every group of a MAIN_ONLY family. Only main saves those keys, some
 * only weekly (the Monday refresh) or on a path-filtered push, so an idle one may still be the
 * only copy pull requests can restore; the idle prune keeps it and takes the superseded ones.
 */
function newestMainOnly(caches) {
  const newest = new Map()
  for (const cache of caches) {
    if (cache.ref !== MAIN_REF) continue
    if (!MAIN_ONLY.some((family) => cache.key.startsWith(family.prefix))) continue
    const group = cacheGroup(cache.key)
    const held = newest.get(group)
    const created = Date.parse(cache.created_at ?? cache.last_accessed_at)
    if (!held || created > held.created) newest.set(group, { id: cache.id, created })
  }
  return new Set([...newest.values()].map((entry) => entry.id))
}

/**
 * The caches to delete, each with its reason: every cache of a pull request that is no longer
 * open, a non-writer Gradle home on main once the release writer's exists, and every cache nobody
 * has read for STALE_AFTER_MS except the newest main entry of each MAIN_ONLY group.
 * @param {{ id: number, ref: string, key: string, size_in_bytes: number, created_at?: string, last_accessed_at: string }[]} caches
 * @param {Set<number>} openPullRequests
 * @param {number} now
 */
export function cachesToPrune(caches, openPullRequests, now) {
  const prune = []
  const writerHome = caches.some(
    (cache) =>
      cache.ref === MAIN_REF && gradleHomeJob(cache.key) === GRADLE_WRITER.cacheKeyJob
  )
  const kept = newestMainOnly(caches)
  for (const cache of caches) {
    if (PROTECTED_KEY_PREFIXES.some((prefix) => cache.key.startsWith(prefix))) continue
    const pull = /^refs\/pull\/(\d+)\/merge$/.exec(cache.ref)
    if (pull && !openPullRequests.has(Number(pull[1]))) {
      prune.push({ ...cache, reason: `pull request #${pull[1]} is closed` })
      continue
    }
    const job = cache.ref === MAIN_REF ? gradleHomeJob(cache.key) : null
    if (job && writerHome && !WRITER_JOBS.has(job)) {
      prune.push({
        ...cache,
        reason: `Gradle home of job ${job}; only ${GRADLE_WRITER.job} writes Gradle's cache on main`,
      })
      continue
    }
    if (kept.has(cache.id)) continue
    const idle = now - Date.parse(cache.last_accessed_at)
    if (Number.isFinite(idle) && idle > STALE_AFTER_MS)
      prune.push({
        ...cache,
        reason: `not read for ${Math.floor(idle / 3_600_000)} hours`,
      })
  }
  return prune
}

/** The pull request number of `--closed-pr`, refused unless a positive whole number. */
export function closedPullRequestNumber(value) {
  const text = String(value ?? '').trim()
  if (!/^[1-9]\d{0,9}$/.test(text))
    throw new Error(`closed_pr_number_required: ${JSON.stringify(value ?? null)}`)
  return Number(text)
}

/** The ref GitHub scopes a pull request's cache entries to. */
export const pullRequestRef = (number) => `refs/pull/${number}/merge`

/**
 * The entries of closed pull request `number`: exactly its merge ref, never main, another pull
 * request, or its head ref.
 * @param {{ id: number, ref: string, key: string, size_in_bytes: number }[]} caches
 * @param {number} number
 */
export function closedPullRequestCaches(caches, number) {
  const ref = pullRequestRef(closedPullRequestNumber(number))
  return caches.filter((cache) => cache.ref === ref)
}

const gb = (bytes) => `${(bytes / 1e9).toFixed(2)} GB`

/**
 * The Actions cache API of one repository, through `fetchImpl`: `list(ref)` reads every page of
 * the entries scoped to `ref`; `remove(id)` deletes one entry and returns the HTTP status.
 */
export function githubCacheClient({
  repository,
  token,
  fetchImpl = fetch,
  perPage = 100,
  requestTimeoutMs = 30_000,
}) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(String(repository ?? '')))
    throw new Error('GITHUB_REPOSITORY is required')
  if (!token) throw new Error('GH_TOKEN is required')
  const base = `https://api.github.com/repos/${repository}/actions/caches`
  const headers = {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'x-github-api-version': '2022-11-28',
  }
  return {
    async list(ref) {
      const entries = []
      for (let page = 1; ; page++) {
        const response = await fetchImpl(
          `${base}?per_page=${perPage}&page=${page}&ref=${encodeURIComponent(ref)}`,
          // A wedged connection fails this request, named, instead of the job's timeout.
          { headers, signal: AbortSignal.timeout(requestTimeoutMs) }
        )
        if (response.status === 403)
          throw new Error(
            `::error::Listing the caches of ${ref} returned 403: the workflow token needs actions: read.`
          )
        if (!response.ok)
          throw new Error(
            `::error::Listing the caches of ${ref} returned ${response.status}.`
          )
        const body = await response.json()
        const batch = body.actions_caches ?? []
        entries.push(...batch)
        if (batch.length < perPage) return entries
      }
    },
    async remove(id) {
      const response = await fetchImpl(`${base}/${id}`, {
        method: 'DELETE',
        headers,
        signal: AbortSignal.timeout(requestTimeoutMs),
      })
      return response.status
    },
  }
}

/**
 * Deletes every cache entry of closed pull request `number` and logs the count and bytes freed.
 * @param {unknown} number
 * @param {{ client: { list: (ref: string) => Promise<any[]>, remove: (id: number) => Promise<number> }, log?: (line: string) => void }} options
 */
export async function deleteClosedPullRequestCaches(
  number,
  { client, log = console.log }
) {
  const pull = closedPullRequestNumber(number)
  const ref = pullRequestRef(pull)
  const caches = closedPullRequestCaches(await client.list(ref), pull)
  let deleted = 0
  let gone = 0
  let freed = 0
  const failed = []
  for (const cache of caches) {
    // A network error, a timeout, a 429 or a 5xx is retried once; then it is reported and the
    // remaining entries are still deleted. A 403 stops the run: no other delete can pass either.
    let status = await removeOnce(client, cache.id)
    if (transient(status)) status = await removeOnce(client, cache.id)
    if (status === 204 || status === 200) {
      deleted++
      freed += cache.size_in_bytes
      log(`Deleted ${cache.key} (${ref}, ${gb(cache.size_in_bytes)}).`)
    } else if (status === 404) {
      gone++
      log(`Already gone: ${cache.key} (${ref}).`)
    } else if (status === 403) {
      throw new Error(
        `::error::Deleting cache ${cache.id} of pull request #${pull} returned 403: the workflow token needs actions: write.`
      )
    } else {
      failed.push({ id: cache.id, status })
      log(
        `::warning::Deleting cache ${cache.id} of pull request #${pull} failed twice (${status}); going on with the rest.`
      )
    }
  }
  log(
    `Deleted ${deleted} cache entries of pull request #${pull} (${ref}), ${gb(freed)} (${freed} bytes) freed; ${gone} already gone${failed.length ? `; ${failed.length} failed` : ''}.`
  )
  if (failed.length)
    throw new Error(
      `::error::Could not delete ${failed.length} of ${caches.length} cache entries of pull request #${pull}: ${failed.map(({ id, status }) => `${id} returned ${status}`).join(', ')}.`
    )
  return { deleted, gone, freed }
}

/** One delete; a thrown network error or timeout reads as status 0. */
async function removeOnce(client, id) {
  try {
    return await client.remove(id)
  } catch {
    return 0
  }
}

const transient = (status) => status === 0 || status === 429 || status >= 500

const gh = (args) => execFileSync('gh', args, { encoding: 'utf8' })

const isMain =
  process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])
const closedAt = process.argv.indexOf('--closed-pr')

if (isMain && closedAt >= 0) {
  try {
    await deleteClosedPullRequestCaches(process.argv[closedAt + 1], {
      client: githubCacheClient({
        repository: process.env.GITHUB_REPOSITORY,
        token: process.env.GH_TOKEN,
      }),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.log(message.startsWith('::error::') ? message : `::error::${message}`)
    process.exitCode = 1
  }
} else if (isMain) {
  const repository = process.env.GITHUB_REPOSITORY
  if (!repository) throw new Error('GITHUB_REPOSITORY is required')
  const caches = JSON.parse(
    gh([
      'api',
      '--paginate',
      '--slurp',
      `repos/${repository}/actions/caches?per_page=100`,
    ])
  ).flatMap((page) => page.actions_caches)
  const open = new Set(
    JSON.parse(
      gh([
        'pr',
        'list',
        '-R',
        repository,
        '--state',
        'open',
        '--limit',
        '500',
        '--json',
        'number',
      ])
    ).map((pr) => pr.number)
  )
  const prune = cachesToPrune(caches, open, Date.now())
  let freed = 0
  for (const cache of prune) {
    // DRY_RUN=true lists what would go and deletes nothing.
    if (process.env.DRY_RUN !== 'true')
      gh(['cache', 'delete', String(cache.id), '-R', repository])
    freed += cache.size_in_bytes
    console.log(
      `${process.env.DRY_RUN === 'true' ? 'Would delete' : 'Deleted'} ${cache.key} (${cache.ref}): ${cache.reason}`
    )
  }
  const total = caches.reduce((sum, cache) => sum + cache.size_in_bytes, 0)
  console.log(
    `Pruned ${prune.length} of ${caches.length} caches, ${(freed / 1e9).toFixed(2)} of ${(total / 1e9).toFixed(2)} GB.`
  )
}
