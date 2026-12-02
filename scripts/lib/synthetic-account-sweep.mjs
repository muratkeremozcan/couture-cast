// Story CC-8.6: the repository sweep for throwaway test accounts.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-109-test-data-hygiene
//
// Every ephemeral account a test tier creates lives in `@synthetic.test`
// (`scripts/lib/synthetic-account.mjs`, `@couture/testing`'s `syntheticEmail`). This module
// finds those accounts in a LOCAL database and deletes them with the rows and storage objects
// they own; `scripts/sweep-synthetic-accounts.mjs` is the CLI over it.
//
// Safety, in the order the code applies it:
// 1. `assertLocalTargets` refuses before any connection opens unless every target host is
//    loopback (DATABASE_URL, SUPABASE_URL, PGHOST, PGHOSTADDR).
// 2. The namespace is the exact domain `synthetic.test` after the only `@`, compared
//    case-insensitively. Seed accounts (`@example.com`) and look-alikes never match.
// 3. The plan pins a cutoff from the database clock (now minus the 60-minute grace window).
//    Accounts created after it are never touched, so a sweep never pulls accounts out from
//    under a live run.
// 4. Accounts a write may still reach (an open signed-upload or cleanup window, a repeating
//    wardrobe deletion) and accounts that created or ended a sponsorship on a post that stays
//    are deferred and reported.
// 5. Apply is ONE transaction: it re-selects the planned accounts under FOR UPDATE, removes
//    their objects while it holds them, checks this database's own `storage.objects` no
//    longer lists them (so the storage API served this database's stack), then deletes the
//    rows under the community privacy guards. Auth users go afterwards, one transaction each,
//    under the signup address lock.
// 6. Retained history (ModerationDecision, ModerationEvent, CommunityPostReport,
//    CommunityCommentAudit, CommunityCommentReport, BillingEvent, ModerationErasureRequest)
//    keeps its rows with SET NULL; a removed image's path is cleared from ModerationEvent and
//    CommunityPostReport, as account erasure does.
// 7. Output carries counts and account ids, never email addresses or connection strings.
import { isLoopbackHost } from '../e2e-real-session/harness.mjs'
import { SYNTHETIC_EMAIL_DOMAIN } from './synthetic-account.mjs'

export const SWEEP_GRACE_MINUTES = 60
/** `COMMUNITY_ERASURE_LATE_WRITE_WINDOW_MS` in community-maintenance.service.ts, in hours. */
export const COMMUNITY_LATE_WRITE_WINDOW_HOURS = 70
/** `SIGNED_UPLOAD_LIFETIME_MS` in apps/api/src/common/signed-upload-expiry.ts, in hours. */
export const SIGNED_UPLOAD_LIFETIME_HOURS = 2
export const WARDROBE_BUCKET = 'wardrobe-images'
export const COMMUNITY_BUCKET = 'community-images'
/** The per-member wardrobe folders: garments, staged uploads and legal-hold copies. */
export const WARDROBE_FOLDERS = ['wardrobe', 'staging', 'held']
const REMOVE_BATCH = 100
/** The only ids the wardrobe path builders accept as a folder segment. */
const PATH_SEGMENT = /^[A-Za-z0-9_-]{1,128}$/

/** A refusal before any connection opens. `variable` names what was refused. */
export class SweepRefusal extends Error {
  /** @param {string} variable @param {string} message */
  constructor(variable, message) {
    super(message)
    this.name = 'SweepRefusal'
    this.variable = variable
  }
}

/**
 * The SQL twin of `isSyntheticEmail`: exactly one `@`, a non-empty local part, and the domain
 * after it equal to `synthetic.test` in any case. The domain is a bound parameter built from
 * the shared constant; no `LIKE` takes user input.
 *
 * @param {string} column  a trusted column reference, e.g. `u.email`
 * @param {number} domainParam  the `$n` index bound to `SYNTHETIC_EMAIL_DOMAIN`
 */
export function namespacePredicate(column, domainParam) {
  return (
    `(lower(split_part(${column}, '@', 2)) = $${domainParam}` +
    ` AND split_part(${column}, '@', 1) <> ''` +
    ` AND ${column} NOT LIKE '%@%@%')`
  )
}

/** @param {string[]} argv */
export function parseSweepArgs(argv) {
  const options = { apply: false, includeRecent: false, storage: true, help: false }
  for (const arg of argv) {
    if (arg === '--apply') options.apply = true
    else if (arg === '--include-recent') options.includeRecent = true
    else if (arg === '--no-storage') options.storage = false
    else if (arg === '--help' || arg === '-h') options.help = true
    else
      throw new SweepRefusal('argv', `Unknown option ${JSON.stringify(arg)}. See --help.`)
  }
  return options
}

export const SWEEP_USAGE = `Usage: npm run db:sweep-synthetic -- [--apply] [--include-recent] [--no-storage]

Deletes local @${SYNTHETIC_EMAIL_DOMAIN} accounts with the rows, storage objects and Auth users
they own. Dry run by default: prints the plan and writes nothing.

  --apply           delete what the plan lists
  --include-recent  also sweep accounts created in the last ${SWEEP_GRACE_MINUTES} minutes
  --no-storage      a database without Supabase Storage (no storage.objects), e.g. CI pg17;
                    refused on a Storage-backed database

Refuses unless DATABASE_URL and SUPABASE_URL (when storage is swept) name localhost,
127.0.0.1 or ::1, and SUPABASE_URL serves the same local stack as DATABASE_URL. Accounts
with an open upload window or a sponsorship on a kept post are deferred and listed.`

/**
 * Answers the trimmed value when it parses as a URL of an allowed protocol whose host is
 * loopback and that carries no host override. The value itself is never echoed: it can hold
 * a password.
 *
 * @param {string} variable
 * @param {string | undefined} value
 * @param {readonly string[]} protocols
 * @returns {string}
 */
function loopbackUrl(variable, value, protocols) {
  const text = (value ?? '').trim()
  if (text === '') throw new SweepRefusal(variable, `Refusing: ${variable} is not set.`)
  let url
  try {
    url = new URL(text)
  } catch {
    throw new SweepRefusal(variable, `Refusing: ${variable} is not a URL.`)
  }
  if (!protocols.includes(url.protocol))
    throw new SweepRefusal(
      variable,
      `Refusing: ${variable} must use ${protocols.join(' or ')}.`
    )
  if (!url.hostname || !isLoopbackHost(url.hostname))
    throw new SweepRefusal(
      variable,
      `Refusing: ${variable} must name localhost, 127.0.0.1 or ::1; this sweep never runs against a hosted or remote database.`
    )
  for (const key of url.searchParams.keys()) {
    if (['host', 'hostaddr'].includes(key.toLowerCase()))
      throw new SweepRefusal(
        variable,
        `Refusing: ${variable} overrides its host with a ${key} parameter.`
      )
  }
  return text
}

/**
 * Refuses unless every target this run could reach is loopback. Runs before any client is
 * built, so a refusal never opens a connection.
 *
 * @param {{ env: Record<string, string | undefined>, apply: boolean, storage: boolean }} options
 * @returns {{ databaseUrl: string, supabaseUrl: string | null, serviceRoleKey: string | null }}
 */
export function assertLocalTargets({ env, apply, storage }) {
  // libpq-style host variables apply when a URL names no host; any set value must be local.
  for (const variable of ['PGHOST', 'PGHOSTADDR']) {
    const value = (env[variable] ?? '').trim()
    if (value !== '' && !isLoopbackHost(value))
      throw new SweepRefusal(
        variable,
        `Refusing: ${variable} is set to a host that is not loopback.`
      )
  }
  const databaseUrl = loopbackUrl('DATABASE_URL', env.DATABASE_URL, [
    'postgres:',
    'postgresql:',
  ])
  const storageTarget = localStorageTarget(env, apply && storage)
  return {
    databaseUrl,
    supabaseUrl: storage ? storageTarget.supabaseUrl : null,
    serviceRoleKey: storage ? storageTarget.serviceRoleKey : null,
  }
}

/**
 * A set SUPABASE_URL is checked even under --no-storage, so nothing hosted is ever in reach.
 * `required` (an --apply that sweeps storage) refuses a missing URL or service role key.
 *
 * @param {Record<string, string | undefined>} env @param {boolean} required
 */
function localStorageTarget(env, required) {
  const supabaseUrl = (env.SUPABASE_URL ?? '').trim()
    ? loopbackUrl('SUPABASE_URL', env.SUPABASE_URL, ['http:', 'https:'])
    : null
  const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim() || null
  if (required && (!supabaseUrl || !serviceRoleKey))
    throw new SweepRefusal(
      supabaseUrl ? 'SUPABASE_SERVICE_ROLE_KEY' : 'SUPABASE_URL',
      'Refusing: --apply sweeps storage objects and needs a local SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. Pass --no-storage only for a database without Supabase Storage.'
    )
  return supabaseUrl && serviceRoleKey
    ? { supabaseUrl, serviceRoleKey }
    : { supabaseUrl: null, serviceRoleKey: null }
}

/**
 * The connection settings for `pg`, built from an accepted DATABASE_URL. The driver would
 * keep the brackets of `[::1]` in its host and hand them to the socket, so the parsed host is
 * passed without them.
 *
 * @param {string} databaseUrl  a value `assertLocalTargets` accepted
 */
export function pgConnectionConfig(databaseUrl) {
  const url = new URL(databaseUrl)
  return {
    host: url.hostname.replace(/^\[(.*)\]$/, '$1'),
    port: url.port ? Number(url.port) : 5432,
    user: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    database:
      url.pathname.length > 1 ? decodeURIComponent(url.pathname.slice(1)) : undefined,
  }
}

/**
 * A fetch for the storage client that refuses any request outside `origin` and never follows
 * a redirect: Node's fetch keeps the service role `apikey` header across a redirect, so a
 * redirecting local endpoint could otherwise send the key off the machine.
 *
 * @param {string} origin  the validated SUPABASE_URL's origin
 * @param {typeof fetch} fetchImpl
 * @returns {typeof fetch}
 */
export function originBoundFetch(origin, fetchImpl) {
  return (input, init) => {
    const target =
      typeof input === 'string' || input instanceof URL ? String(input) : input.url
    let requested
    try {
      requested = new URL(target).origin
    } catch {
      return Promise.reject(new Error('Storage request refused: not a URL.'))
    }
    if (requested !== origin)
      return Promise.reject(
        new Error('Storage request refused: it leaves the validated SUPABASE_URL origin.')
      )
    return fetchImpl(input, { ...init, redirect: 'error' })
  }
}

/** @param {{ query: Function }} db @param {string} name */
async function relationExists(db, name) {
  const { rows } = await db.query('SELECT to_regclass($1) IS NOT NULL AS present', [name])
  return rows[0]?.present === true
}

/** @param {{ query: Function }} db */
async function authUsersShape(db) {
  if (!(await relationExists(db, 'auth.users'))) return null
  const { rows } = await db.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'auth' AND table_name = 'users'`
  )
  const columns = new Set(rows.map((row) => row.column_name))
  return { hasCreatedAt: columns.has('created_at') }
}

/** The FK columns in `public` that point at public."User", with what a member delete does. */
async function userReferences(db) {
  const { rows } = await db.query(
    `SELECT format('%I.%I', s.nspname, c.relname) AS "table", quote_ident(a.attname) AS "column",
            CASE k.confdeltype WHEN 'c' THEN 'cascade' WHEN 'n' THEN 'set null'
              WHEN 'd' THEN 'set default' ELSE 'restrict' END AS action
       FROM pg_constraint k
       JOIN pg_class c ON c.oid = k.conrelid
       JOIN pg_namespace s ON s.oid = c.relnamespace
       JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey)
      WHERE k.contype = 'f' AND k.confrelid = to_regclass('public."User"') AND s.nspname = 'public'
      ORDER BY 1, 2`
  )
  return rows
}

const unique = (values) =>
  [...new Set(values.filter((value) => typeof value === 'string'))].sort()

/**
 * The guard subjects a delete of these members reaches, mirroring `memberSubjects` in
 * `apps/api/integration/helpers/privacy-guards.ts`: the members, the teens of their guardian
 * consents, their posts and every post they commented on. Posts they reacted to are added
 * too; the extra exclusive guard costs nothing and covers reaction invalidation.
 *
 * @param {{ query: Function }} db @param {string[]} ids
 */
export async function memberSubjects(db, ids) {
  if (ids.length === 0) return { members: [], posts: [] }
  const teens = await db.query(
    'SELECT DISTINCT teen_id AS id FROM public."GuardianConsent" WHERE guardian_id = ANY($1::text[])',
    [ids]
  )
  const posts = await db.query(
    `SELECT id FROM public."LookbookPost" WHERE user_id = ANY($1::text[])
     UNION SELECT post_id FROM public."CommunityComment" WHERE user_id = ANY($1::text[])
     UNION SELECT post_id FROM public."CommunityReaction" WHERE user_id = ANY($1::text[])`,
    [ids]
  )
  return {
    members: unique([...ids, ...teens.rows.map((row) => row.id)]),
    posts: unique(posts.rows.map((row) => row.id)),
  }
}

/**
 * Accounts a write may still reach. A signed upload can land until its expiry (community
 * drafts: `COMMUNITY_ERASURE_LATE_WRITE_WINDOW_MS`, 70 hours; wardrobe, silhouette and palette
 * sessions: `SIGNED_UPLOAD_LIFETIME_MS`, 2 hours), a publication or held-copy claim until its
 * cleanup horizon, and a repeating wardrobe deletion keeps its obligation until `repeat_until`.
 * Sweeping such an account would let the late write recreate an object nothing owns.
 *
 * @param {{ query: Function }} db @param {string[]} ids
 * @returns {Promise<Map<string, string>>} account id to reason
 */
async function openWriteWindows(db, ids) {
  if (ids.length === 0) return new Map()
  const { rows } = await db.query(
    `WITH clock AS (SELECT (now() AT TIME ZONE 'UTC') AS t)
     SELECT p.user_id AS id, 'community upload window' AS reason
       FROM public."LookbookPost" p, clock
      WHERE p.user_id = ANY($1::text[])
        AND p.upload_expires_at > clock.t - make_interval(hours => $2::int)
     UNION ALL
     SELECT g.user_id, 'garment upload or cleanup window'
       FROM public."GarmentItem" g, clock
      WHERE g.user_id = ANY($1::text[])
        AND (g.upload_expires_at > clock.t - make_interval(hours => $3::int)
             OR g.publish_cleanup_until > clock.t OR g.held_source_cleanup_until > clock.t)
     UNION ALL
     SELECT s.user_id, 'silhouette upload or cleanup window'
       FROM public."SilhouetteProfile" s, clock
      WHERE s.user_id = ANY($1::text[])
        AND (s.my_form_upload_expires_at > clock.t - make_interval(hours => $3::int)
             OR s.my_form_publish_cleanup_until > clock.t)
     UNION ALL
     SELECT pp.user_id, 'palette selfie upload or cleanup window'
       FROM public."PaletteProfile" pp, clock
      WHERE pp.user_id = ANY($1::text[])
        AND (pp.selfie_upload_expires_at > clock.t - make_interval(hours => $3::int)
             OR pp.selfie_publish_cleanup_until > clock.t)
     UNION ALL
     SELECT f.id, 'wardrobe deletion still repeating'
       FROM unnest($1::text[]) AS f(id), clock
       JOIN public."WardrobeObjectDeletion" w ON w.repeat_until > clock.t
      WHERE starts_with(w.object_path, 'wardrobe/' || f.id || '/')
         OR starts_with(w.object_path, 'staging/' || f.id || '/')
         OR starts_with(w.object_path, 'held/' || f.id || '/')
      ORDER BY 1, 2`,
    [ids, COMMUNITY_LATE_WRITE_WINDOW_HOURS, SIGNED_UPLOAD_LIFETIME_HOURS]
  )
  const reasons = new Map()
  for (const row of rows) if (!reasons.has(row.id)) reasons.set(row.id, row.reason)
  return reasons
}

/**
 * Accounts that created or ended a sponsorship on a post this sweep keeps. Deleting them would
 * take the sponsorship with them (its actor columns are RESTRICT), so they are skipped; the
 * kept set shrinks until no sponsorship crosses it.
 *
 * @param {{ query: Function }} db @param {string[]} ids
 */
async function sponsorshipActorsOnKeptPosts(db, ids) {
  if (ids.length === 0) return []
  const { rows } = await db.query(
    `SELECT DISTINCT actor.id
       FROM public."CommunityPostSponsorship" s
       JOIN public."LookbookPost" p ON p.id = s.post_id
       CROSS JOIN LATERAL (VALUES (s.created_by_id), (s.ended_by_id)) AS actor(id)
      WHERE actor.id = ANY($1::text[]) AND NOT (p.user_id = ANY($1::text[]))
      ORDER BY 1`,
    [ids]
  )
  return rows.map((row) => row.id)
}

/**
 * Splits namespace accounts into those the sweep may delete and those it defers, with why.
 *
 * @param {{ query: Function }} db @param {string[]} ids
 */
export async function classifyAccounts(db, ids) {
  const deferred = new Map(await openWriteWindows(db, ids))
  let eligible = ids.filter((id) => !deferred.has(id))
  for (;;) {
    const crossing = await sponsorshipActorsOnKeptPosts(db, eligible)
    if (crossing.length === 0) break
    for (const id of crossing) deferred.set(id, 'sponsorship on a post that stays')
    eligible = eligible.filter((id) => !deferred.has(id))
  }
  return {
    eligible,
    deferred: [...deferred.entries()]
      .map(([id, reason]) => ({ id, reason }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  }
}

/**
 * The objects the swept accounts own. Wardrobe objects come from this database's own
 * `storage.objects` (so the database and the storage stack are the same one); community
 * objects from the swept posts, minus any path a post that stays still names.
 *
 * @param {{ query: Function }} db @param {string[]} ids @param {boolean} storageBacked
 */
async function ownedObjects(db, ids, storageBacked) {
  if (ids.length === 0) return { wardrobe: [], community: [], communityKept: 0 }
  const { rows } = await db.query(
    `SELECT DISTINCT p.image_object_path AS path,
            EXISTS (SELECT 1 FROM public."LookbookPost" o
                     WHERE o.image_object_path = p.image_object_path
                       AND NOT (o.user_id = ANY($1::text[]))) AS shared
       FROM public."LookbookPost" p
      WHERE p.user_id = ANY($1::text[]) AND p.image_object_path IS NOT NULL
      ORDER BY 1`,
    [ids]
  )
  let wardrobe = []
  if (storageBacked) {
    const listed = await db.query(
      `SELECT o.name FROM storage.objects o
        WHERE o.bucket_id = $1
          AND EXISTS (SELECT 1 FROM unnest($2::text[]) AS folder
                       WHERE starts_with(o.name, folder || '/'))
        ORDER BY 1`,
      [WARDROBE_BUCKET, wardrobeFolders(ids)]
    )
    wardrobe = listed.rows.map((row) => row.name)
  }
  return {
    wardrobe,
    community: rows.filter((row) => !row.shared).map((row) => row.path),
    communityKept: rows.filter((row) => row.shared).length,
  }
}

/** @param {string[]} ids */
export function wardrobeFolders(ids) {
  return ids
    .filter((id) => PATH_SEGMENT.test(id))
    .flatMap((id) => WARDROBE_FOLDERS.map((folder) => `${folder}/${id}`))
}

/**
 * The Auth predicate: the namespace, and older than the pinned cutoff when the table records
 * `created_at`. Parameters: $1 domain, $2 cutoff (naive UTC text).
 *
 * @param {{ hasCreatedAt: boolean }} auth
 */
function authWhere(auth) {
  return (
    namespacePredicate('a.email', 1) +
    (auth.hasCreatedAt
      ? " AND a.created_at < ($2::timestamp AT TIME ZONE 'UTC')"
      : ' AND $2::timestamp IS NOT NULL')
  )
}

/**
 * Reads the database and answers what a sweep would delete. Writes nothing. The cutoff is the
 * database clock minus the grace window (or the clock itself under --include-recent), pinned
 * here so the apply step can never reach an account created after planning.
 *
 * @param {{
 *   db: { query: Function },
 *   includeRecent?: boolean,
 *   graceMinutes?: number,
 * }} options
 */
export async function planSweep({
  db,
  includeRecent = false,
  graceMinutes = SWEEP_GRACE_MINUTES,
}) {
  if (!(await relationExists(db, 'public."User"')))
    throw new Error('The database has no "User" table; run the migrations first.')

  const clock = await db.query(
    `SELECT to_char((now() AT TIME ZONE 'UTC') - make_interval(mins => $1::int),
                    'YYYY-MM-DD"T"HH24:MI:SS.US') AS cutoff`,
    [includeRecent ? 0 : graceMinutes]
  )
  const cutoff = clock.rows[0].cutoff
  const { rows: candidates } = await db.query(
    `SELECT u.id, u.created_at >= $2::timestamp AS recent
       FROM public."User" u
      WHERE ${namespacePredicate('u.email', 1)}
      ORDER BY u.id`,
    [SYNTHETIC_EMAIL_DOMAIN, cutoff]
  )
  const recentAccounts = candidates.filter((row) => row.recent).map((row) => row.id)
  const { eligible: accounts, deferred } = await classifyAccounts(
    db,
    candidates.filter((row) => !row.recent).map((row) => row.id)
  )

  const tables = []
  if (accounts.length > 0) {
    for (const reference of await userReferences(db)) {
      const { rows } = await db.query(
        `SELECT count(*)::int AS rows FROM ${reference.table} WHERE ${reference.column} = ANY($1::text[])`,
        [accounts]
      )
      if (rows[0].rows > 0) tables.push({ ...reference, rows: rows[0].rows })
    }
  }

  const storageBacked = await relationExists(db, 'storage.objects')
  const objects = await ownedObjects(db, accounts, storageBacked)

  const auth = await authUsersShape(db)
  let authCandidates = []
  let authUsers = null
  if (auth) {
    const { rows } = await db.query(
      `SELECT a.id::text AS id,
              EXISTS (SELECT 1 FROM public."User" u
                       WHERE lower(u.email) = lower(a.email)
                         AND NOT (u.id = ANY($3::text[]))) AS held
         FROM auth.users a
        WHERE ${authWhere(auth)}
        ORDER BY 1`,
      [SYNTHETIC_EMAIL_DOMAIN, cutoff, accounts]
    )
    authCandidates = rows.map((row) => row.id)
    authUsers = rows.filter((row) => !row.held).length
  }

  return {
    includeRecent,
    graceMinutes,
    cutoff,
    accounts,
    recentAccounts,
    deferred,
    tables,
    wardrobeFolders: wardrobeFolders(accounts),
    storageBacked,
    buckets: storageBacked
      ? { [WARDROBE_BUCKET]: objects.wardrobe, [COMMUNITY_BUCKET]: objects.community }
      : null,
    communityPaths: objects.community,
    communityPathsKept: objects.communityKept,
    authCandidates,
    authUsers,
    authHasCreatedAt: auth?.hasCreatedAt ?? null,
  }
}

/** @param {unknown} result */
function storageError(result) {
  if (result && typeof result === 'object' && 'error' in result && result.error)
    return result.error instanceof Error
      ? result.error.message
      : String(result.error.message ?? result.error)
  return null
}

/**
 * Removes the objects through the storage API, then checks this database's own
 * `storage.objects` no longer holds any of them. A remove error or a leftover (the API answered
 * for another stack, or the remove did not complete) throws, so the caller rolls back.
 *
 * @param {{ query: Function }} db
 * @param {{ remove(bucket: string, paths: string[]): Promise<unknown> }} storage
 * @param {Record<string, string[]>} buckets
 */
async function removeObjects(db, storage, buckets) {
  const removed = { [WARDROBE_BUCKET]: 0, [COMMUNITY_BUCKET]: 0 }
  for (const [bucket, paths] of Object.entries(buckets)) {
    for (let start = 0; start < paths.length; start += REMOVE_BATCH) {
      const batch = paths.slice(start, start + REMOVE_BATCH)
      let result
      try {
        result = await storage.remove(bucket, batch)
      } catch (error) {
        throw new Error(
          `Storage remove failed in ${bucket}; no row was deleted: ${error instanceof Error ? error.message : String(error)}`
        )
      }
      const message = storageError(result)
      if (message)
        throw new Error(
          `Storage remove failed in ${bucket}; no row was deleted: ${message}`
        )
      removed[bucket] += batch.length
    }
  }
  const { rows } = await db.query(
    `SELECT count(*)::int AS left FROM storage.objects o
      WHERE (o.bucket_id = $1 AND o.name = ANY($2::text[]))
         OR (o.bucket_id = $3 AND o.name = ANY($4::text[]))`,
    [
      WARDROBE_BUCKET,
      buckets[WARDROBE_BUCKET] ?? [],
      COMMUNITY_BUCKET,
      buckets[COMMUNITY_BUCKET] ?? [],
    ]
  )
  if (rows[0].left > 0)
    throw new Error(
      `Storage still holds ${rows[0].left} removed object(s) in this database's storage.objects: SUPABASE_URL does not serve this database, or the remove did not complete. No row was deleted.`
    )
  return removed
}

/**
 * Deletes, in ONE transaction: re-selects the planned accounts under `FOR UPDATE` (still in the
 * namespace, still older than the pinned cutoff, still without an open write window or a
 * sponsorship on a kept post), removes their objects while the transaction holds them, clears
 * the swept image paths from retained moderation history, and deletes the rows. Auth users go
 * afterwards, one transaction each.
 *
 * A storage-backed database refuses to run without a storage client, and a storage client
 * refuses a database without `storage.objects`, before any write. A SQL failure after the
 * objects went leaves the rows for a rerun, which finds nothing left to remove and finishes.
 *
 * @param {{
 *   db: { query: Function },
 *   storage?: { remove(bucket: string, paths: string[]): Promise<unknown> } | null,
 *   plan: Awaited<ReturnType<typeof planSweep>>,
 * }} options
 */
export async function executeSweep({ db, storage = null, plan }) {
  let removed = null
  const deleted = {}
  let deferred = []
  const count = (label, result) => {
    deleted[label] = (deleted[label] ?? 0) + (result.rowCount ?? 0)
  }

  await db.query('BEGIN')
  try {
    const storageBacked = await relationExists(db, 'storage.objects')
    if (storageBacked && !storage)
      throw new Error(
        'Refusing: this database has Supabase Storage (storage.objects), so --apply needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for its own stack. --no-storage is only for a database without Storage.'
      )
    if (!storageBacked && storage)
      throw new Error(
        'Refusing: this database has no storage.objects, so SUPABASE_URL cannot be its storage stack. Pass --no-storage.'
      )

    if (plan.accounts.length > 0) {
      const subjects = await memberSubjects(db, plan.accounts)
      await db.query(
        'SELECT public.community_privacy_guards($1::text[], $2::text[], true)',
        [subjects.members, subjects.posts]
      )
      const locked = await db.query(
        `SELECT u.id FROM public."User" u
          WHERE u.id = ANY($1::text[]) AND ${namespacePredicate('u.email', 2)}
            AND u.created_at < $3::timestamp
          ORDER BY u.id FOR UPDATE`,
        [plan.accounts, SYNTHETIC_EMAIL_DOMAIN, plan.cutoff]
      )
      const classified = await classifyAccounts(
        db,
        locked.rows.map((row) => row.id)
      )
      deferred = classified.deferred
      const ids = classified.eligible

      if (ids.length > 0) {
        const objects = await ownedObjects(db, ids, storageBacked)
        if (storage)
          removed = await removeObjects(db, storage, {
            [WARDROBE_BUCKET]: objects.wardrobe,
            [COMMUNITY_BUCKET]: objects.community,
          })
        // Retained history keeps its rows and loses only the pointer at a removed object, as
        // account erasure does (community-maintenance.service.ts).
        for (const table of ['ModerationEvent', 'CommunityPostReport'])
          count(
            `${table}.image_object_path cleared`,
            await db.query(
              `UPDATE public."${table}" SET image_object_path = NULL
                WHERE image_object_path = ANY($1::text[])`,
              [objects.community]
            )
          )
        await deleteAccountRows(db, ids, count)
      }
    }
    await db.query('COMMIT')
  } catch (error) {
    await db.query('ROLLBACK').catch(() => undefined)
    throw error
  }

  const auth = await authUsersShape(db)
  const authResult = auth
    ? await deleteAuthUsers(db, auth, plan)
    : { deleted: null, keptForAppAccount: 0 }

  return {
    removed,
    deleted,
    deferred,
    authDeleted: authResult.deleted,
    authKept: authResult.keptForAppAccount,
  }
}

/**
 * The row deletes inside the open transaction, RESTRICT children first (facts from the
 * migrations); the User delete cascades the rest.
 *
 * @param {{ query: Function }} db @param {string[]} ids @param {Function} count
 */
async function deleteAccountRows(db, ids, count) {
  // Every sponsorship an account in `ids` created or ended sits on a swept post (see
  // classifyAccounts), so only sponsorships of swept posts go.
  count(
    'CommunityPostSponsorship',
    await db.query(
      `DELETE FROM public."CommunityPostSponsorship"
        WHERE post_id IN (SELECT id FROM public."LookbookPost" WHERE user_id = ANY($1::text[]))`,
      [ids]
    )
  )
  const simple = [
    ['OutfitRecommendation', 'user_id = ANY($1::text[])'],
    [
      'PaletteInsights',
      `user_id = ANY($1::text[])
        OR garment_item_id IN (SELECT id FROM public."GarmentItem" WHERE user_id = ANY($1::text[]))`,
    ],
    ['GarmentItem', 'user_id = ANY($1::text[])'],
    ['GuardianInvitation', 'teen_id = ANY($1::text[])'],
    ['GuardianConsent', 'guardian_id = ANY($1::text[]) OR teen_id = ANY($1::text[])'],
    ['UserProfile', 'user_id = ANY($1::text[])'],
    ['ComfortPreferences', 'user_id = ANY($1::text[])'],
  ]
  for (const [table, where] of simple)
    count(table, await db.query(`DELETE FROM public."${table}" WHERE ${where}`, [ids]))
  // Only settled deletion work goes; an account with a repeating row was deferred.
  count(
    'WardrobeObjectDeletion',
    await db.query(
      `DELETE FROM public."WardrobeObjectDeletion"
        WHERE (repeat_until IS NULL OR repeat_until <= (now() AT TIME ZONE 'UTC'))
          AND EXISTS (SELECT 1 FROM unnest($1::text[]) AS folder
                       WHERE starts_with(object_path, folder || '/'))`,
      [wardrobeFolders(ids)]
    )
  )
  // AuditLog is append-only by trigger; the triggers stand down only for this statement,
  // and only when there is a row to delete.
  const audit = await db.query(
    'SELECT EXISTS (SELECT 1 FROM public."AuditLog" WHERE user_id = ANY($1::text[])) AS present',
    [ids]
  )
  if (audit.rows[0]?.present === true) {
    await db.query('SAVEPOINT sweep_audit_log')
    await db.query("SET LOCAL session_replication_role = 'replica'")
    count(
      'AuditLog',
      await db.query('DELETE FROM public."AuditLog" WHERE user_id = ANY($1::text[])', [
        ids,
      ])
    )
    await db.query('RESET session_replication_role')
    await db.query('RELEASE SAVEPOINT sweep_audit_log')
  }
  // The namespace predicate is repeated here so no id outside it can ever be deleted.
  count(
    'User',
    await db.query(
      `DELETE FROM public."User" u WHERE u.id = ANY($1::text[]) AND ${namespacePredicate('u.email', 2)}`,
      [ids, SYNTHETIC_EMAIL_DOMAIN]
    )
  )
}

/**
 * Deletes the planned Auth users one transaction each, the way the product's orphan sweep does
 * (`apps/api/src/modules/auth/orphan-auth-user-sweep.ts`): take the signup address lock, then
 * delete only when the row is still in the namespace, still older than the pinned cutoff, and
 * no app account holds the address. A signup that finishes first keeps its identity.
 *
 * @param {{ query: Function }} db @param {{ hasCreatedAt: boolean }} auth
 * @param {{ authCandidates: string[], cutoff: string }} plan
 */
async function deleteAuthUsers(db, auth, plan) {
  let deleted = 0
  let keptForAppAccount = 0
  for (const id of plan.authCandidates) {
    await db.query('BEGIN')
    try {
      const found = await db.query(
        `SELECT a.email FROM auth.users a WHERE a.id::text = $3 AND ${authWhere(auth)}`,
        [SYNTHETIC_EMAIL_DOMAIN, plan.cutoff, id]
      )
      if (found.rows.length > 0) {
        const email = String(found.rows[0].email).trim().toLowerCase()
        await db.query("SELECT pg_advisory_xact_lock(hashtext('user_email:' || $1))", [
          email,
        ])
        const held = await db.query(
          'SELECT 1 FROM public."User" WHERE lower(email) = $1 LIMIT 1',
          [email]
        )
        if (held.rows.length > 0) keptForAppAccount += 1
        else {
          const result = await db.query(
            `DELETE FROM auth.users a
              WHERE a.id::text = $3 AND lower(trim(a.email)) = $4 AND ${authWhere(auth)}`,
            [SYNTHETIC_EMAIL_DOMAIN, plan.cutoff, id, email]
          )
          deleted += result.rowCount ?? 0
        }
      }
      await db.query('COMMIT')
    } catch (error) {
      await db.query('ROLLBACK').catch(() => undefined)
      throw error
    }
  }
  return { deleted, keptForAppAccount }
}

/**
 * The plan as printable lines: counts and account ids, never an email or a URL.
 *
 * @param {Awaited<ReturnType<typeof planSweep>>} plan
 */
export function describePlan(plan) {
  const lines = [
    `Namespace: @${SYNTHETIC_EMAIL_DOMAIN}`,
    `Accounts to sweep: ${plan.accounts.length}`,
    plan.includeRecent
      ? 'Grace window: off (--include-recent)'
      : `Skipped inside the ${plan.graceMinutes}-minute grace window: ${plan.recentAccounts.length}`,
    `Deferred (open write window or sponsorship on a kept post): ${plan.deferred.length}`,
  ]
  for (const { id, reason } of plan.deferred) lines.push(`  deferred ${id}: ${reason}`)
  if (plan.accounts.length > 0)
    lines.push(...plan.accounts.map((id) => `  account ${id}`))
  lines.push('Rows that reference these accounts:')
  if (plan.tables.length === 0) lines.push('  none')
  for (const row of plan.tables)
    lines.push(`  ${row.table}.${row.column}: ${row.rows} (${row.action})`)
  if (plan.buckets) {
    lines.push("Storage objects (from this database's storage.objects and swept posts):")
    for (const [bucket, paths] of Object.entries(plan.buckets))
      lines.push(`  ${bucket}: ${paths.length}`)
  } else {
    lines.push(
      `Storage objects: none, this database has no storage.objects (${plan.communityPaths.length} community path(s) named by rows)`
    )
  }
  if (plan.communityPathsKept > 0)
    lines.push(`  kept, still named by a post that stays: ${plan.communityPathsKept}`)
  lines.push(
    plan.authUsers === null
      ? 'Auth users: skipped, this database has no auth.users table'
      : `Auth users: ${plan.authUsers} (deleted only when no app account holds the address)`
  )
  return lines
}

/** @param {Awaited<ReturnType<typeof executeSweep>>} result */
export function describeResult(result) {
  const lines = ['Deleted:']
  if (result.removed)
    for (const [bucket, count] of Object.entries(result.removed))
      lines.push(`  ${bucket} objects: ${count}`)
  else lines.push('  storage: none (no storage.objects, or nothing to remove)')
  const tables = Object.entries(result.deleted).filter(([, count]) => count > 0)
  if (tables.length === 0) lines.push('  app rows: none')
  for (const [table, count] of tables) lines.push(`  ${table}: ${count}`)
  if (result.deferred.length > 0) {
    lines.push(`  deferred at apply: ${result.deferred.length}`)
    for (const { id, reason } of result.deferred) lines.push(`    ${id}: ${reason}`)
  }
  lines.push(
    result.authDeleted === null
      ? '  auth users: skipped, this database has no auth.users table'
      : `  auth users: ${result.authDeleted} (kept, an app account holds the address: ${result.authKept})`
  )
  return lines
}

/**
 * The CLI body, with every side effect injected. Answers the exit code.
 *
 * @param {{
 *   argv: string[],
 *   env: Record<string, string | undefined>,
 *   connect: (databaseUrl: string) => Promise<{ query: Function, end(): Promise<void> }>,
 *   createStorage: (supabaseUrl: string, serviceRoleKey: string) => {
 *     remove(bucket: string, paths: string[]): Promise<unknown>,
 *   },
 *   log?: (line: string) => void,
 *   error?: (line: string) => void,
 * }} options
 */
export async function runSweep({
  argv,
  env,
  connect,
  createStorage,
  log = console.log,
  error = console.error,
}) {
  let options
  let targets
  try {
    options = parseSweepArgs(argv)
    if (options.help) {
      log(SWEEP_USAGE)
      return 0
    }
    targets = assertLocalTargets({ env, apply: options.apply, storage: options.storage })
  } catch (refusal) {
    error(refusal instanceof Error ? refusal.message : String(refusal))
    return 1
  }

  const storage =
    targets.supabaseUrl && targets.serviceRoleKey
      ? createStorage(targets.supabaseUrl, targets.serviceRoleKey)
      : null

  let db
  try {
    db = await connect(targets.databaseUrl)
    const plan = await planSweep({ db, includeRecent: options.includeRecent })
    for (const line of describePlan(plan)) log(line)
    if (!options.apply) {
      log('Dry run: nothing was deleted. Pass --apply to sweep.')
      return 0
    }
    const result = await executeSweep({ db, storage, plan })
    for (const line of describeResult(result)) log(line)
    return 0
  } catch (failure) {
    error(`Sweep failed: ${failure instanceof Error ? failure.message : String(failure)}`)
    return 1
  } finally {
    await db?.end().catch(() => undefined)
  }
}
