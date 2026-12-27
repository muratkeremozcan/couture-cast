// Story 8.17 owner: rows that name a member inside JSON, where no foreign key can reach them.
import { Prisma, type PrismaClient } from '@prisma/client'
import { interactiveTransaction } from '../../prisma/prisma-client.js'

type Tx = Prisma.TransactionClient
type JsonTable = 'EventEnvelope' | 'telemetry_events' | 'JobFailure'

type MentionTable = {
  table: JsonTable
  column: string
  /** An indexed time the row was written, which the scan follows. */
  written: 'created_at' | 'failed_at'
  ownerColumn: boolean
}

const MENTION_TABLES: readonly MentionTable[] = [
  { table: 'EventEnvelope', column: 'payload', written: 'created_at', ownerColumn: true },
  {
    table: 'telemetry_events',
    column: 'properties',
    written: 'created_at',
    ownerColumn: true,
  },
  { table: 'JobFailure', column: 'job_data', written: 'failed_at', ownerColumn: false },
]

/** Rows are changed a batch at a time: one member can have many events. */
const ROW_BATCH = 500
/** Rows one scan transaction reads. Most name somebody else, and only their time is kept. */
export const SCAN_PAGE = 2_000
const SCAN_TRANSACTION = { timeout: 30_000, maxWait: 5_000 }
/** Longer than any transaction may run, so a row still being written during a search is newer. */
const WRITE_MARGIN_MS = 5 * 60 * 1000

type MentionRow = {
  id: string
  owner: string | null
  channel: string | null
  body: Prisma.JsonValue
}

/** Every string in the JSON, keys included: a map keyed by member id names members too. */
function strings(value: Prisma.JsonValue | undefined, found = new Set<string>()) {
  if (typeof value === 'string') found.add(value)
  else if (Array.isArray(value)) for (const entry of value) strings(entry, found)
  else if (value && typeof value === 'object')
    for (const [key, entry] of Object.entries(value)) {
      found.add(key)
      strings(entry, found)
    }
  return found
}

/** The JSON without any string `drop` matches: such a value, list entry or key goes. */
export function withoutMentions(
  value: Prisma.JsonValue | undefined,
  drop: (text: string, key?: string) => boolean,
  dropKey: (key: string) => boolean = drop
): Prisma.JsonValue {
  if (Array.isArray(value))
    return value
      .filter((entry) => !(typeof entry === 'string' && drop(entry)))
      .map((entry) => withoutMentions(entry, drop, dropKey))
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([key, entry]) =>
            !dropKey(key) && !(typeof entry === 'string' && drop(entry, key))
        )
        .map(([key, entry]) => [key, withoutMentions(entry, drop, dropKey)])
    )
  return value ?? null
}

async function rewrite(
  tx: Tx,
  table: JsonTable,
  column: string,
  id: string,
  body: Prisma.JsonValue
) {
  await tx.$executeRaw`UPDATE ${Prisma.raw(`"${table}"`)}
    SET ${Prisma.raw(`"${column}"`)} = ${JSON.stringify(body)}::jsonb WHERE id = ${id}`
}

/**
 * What consent mail says about each side, and about the consent itself. A copy that belonged to a
 * departing member keeps the other side's fields.
 */
const CONSENT_FIELDS = {
  teenId: ['teenId', 'teenEmail'],
  guardianId: ['guardianId', 'guardianEmail'],
  neither: ['consentLevel', 'grantedAt', 'revokedAt', 'recipientRole'],
} as const

/** The text fields of a departing member's own row that are not about them. */
function fieldsOfOthers({ channel, body }: MentionRow, userId: string): Set<string> {
  if (!channel?.startsWith('email.guardian-consent-')) return new Set()
  const { teenId, guardianId } = (body ?? {}) as Prisma.JsonObject
  return new Set([
    ...CONSENT_FIELDS.neither,
    ...(teenId === userId ? [] : CONSENT_FIELDS.teenId),
    ...(guardianId === userId ? [] : CONSENT_FIELDS.guardianId),
  ])
}

const names = ({ table, column, written, ownerColumn }: MentionTable) => ({
  table: Prisma.raw(`"${table}"`),
  body: Prisma.raw(`"${column}"`),
  written: Prisma.raw(`"${written}"`),
  owner: ownerColumn ? Prisma.raw('user_id') : Prisma.raw('NULL::text'),
  channel: table === 'EventEnvelope' ? Prisma.raw('channel') : Prisma.raw('NULL::text'),
})

/**
 * Removes the event and telemetry rows the member owns. One that names another member stays for
 * them, without its owner and without what it says about this one.
 */
export async function removeOwnedRows(tx: Tx, userId: string): Promise<void> {
  for (const table of MENTION_TABLES) {
    if (!table.ownerColumn) continue
    const sql = names(table)
    for (;;) {
      const rows = await tx.$queryRaw<MentionRow[]>`
        SELECT id, ${sql.owner} AS owner, ${sql.channel} AS channel, ${sql.body} AS body
          FROM ${sql.table} WHERE user_id = ${userId} LIMIT ${ROW_BATCH}`
      if (rows.length === 0) break
      await removeFromRows(tx, table, userId, rows)
    }
  }
}

/** The last row a scan has read in one table. */
type ScanPoint = { at: string; id: string }
type ScanProgress = Partial<Record<JsonTable, ScanPoint>>
const EPOCH: ScanPoint = { at: new Date(0).toISOString(), id: '' }

type ScanOptions = {
  requestId: string
  userId: string
  outOfTime: () => boolean
  pageSize?: number
}

/**
 * Removes the member from the event, telemetry and failed-job rows that name them in their JSON.
 * Ids match whole strings only, so one that merely starts with this one never matches. A row about
 * nobody else goes; any other stays, without this member's id.
 *
 * No index finds a name inside JSON, so every row is read once, oldest first, a page per
 * transaction. The page and the point it reached commit together, so a stop or a spent budget
 * costs one page. It reads up to a few minutes ago, where no row can still be uncommitted;
 * {@link removeRecentMentions} does the rest. True when it got there.
 */
export async function scanMentions(
  prisma: PrismaClient,
  { requestId, userId, outOfTime, pageSize = SCAN_PAGE }: ScanOptions
): Promise<boolean> {
  const until = new Date(Date.now() - WRITE_MARGIN_MS)
  for (const table of MENTION_TABLES)
    for (let more = true; more; ) {
      if (outOfTime()) return false
      more = await interactiveTransaction(
        prisma,
        async (tx) => {
          // Two copies of the worker take turns here, and the second reads on from the first.
          await tx.$queryRaw`SELECT 1 FROM "AccountDeletionRequest" WHERE id = ${requestId} FOR UPDATE`
          const progress = await readProgress(tx, requestId)
          const from = progress[table.table] ?? EPOCH
          const page = await readPage(tx, table, userId, from, pageSize, until)
          await removeNamed(tx, table, userId, page)
          const last = page.at(-1)
          const done = page.length < pageSize
          const reached =
            last && !done ? { at: last.at.toISOString(), id: last.id } : null
          await tx.accountDeletionRequest.update({
            where: { id: requestId },
            data: {
              mention_scan: {
                ...progress,
                [table.table]:
                  reached ?? laterOf(from, { at: until.toISOString(), id: '' }),
              },
            },
          })
          return !done
        },
        SCAN_TRANSACTION
      )
    }
  return true
}

/** {@link scanMentions} for the few minutes it leaves out, inside the last transaction. */
export async function removeRecentMentions(
  tx: Tx,
  requestId: string,
  userId: string
): Promise<void> {
  const progress = await readProgress(tx, requestId)
  for (const table of MENTION_TABLES) {
    const from = progress[table.table]
    if (!from) throw new Error('The scan has not read this table')
    let point = from
    for (;;) {
      const page = await readPage(tx, table, userId, point, SCAN_PAGE)
      await removeNamed(tx, table, userId, page)
      const last = page.at(-1)
      if (!last || page.length < SCAN_PAGE) break
      point = { at: last.at.toISOString(), id: last.id }
    }
  }
}

const laterOf = (a: ScanPoint, b: ScanPoint) => (a.at > b.at ? a : b)

async function readProgress(tx: Tx, requestId: string): Promise<ScanProgress> {
  const request = await tx.accountDeletionRequest.findUniqueOrThrow({
    where: { id: requestId },
    select: { mention_scan: true },
  })
  return (request.mention_scan ?? {}) as ScanProgress
}

type PageRow = { id: string; at: Date; named: boolean | null }

function readPage(
  tx: Tx,
  table: MentionTable,
  userId: string,
  from: ScanPoint,
  pageSize: number,
  until?: Date
): Promise<PageRow[]> {
  const sql = names(table)
  const settled = until
    ? Prisma.sql`AND ${sql.written} < ${until}::timestamp`
    : Prisma.empty
  return tx.$queryRaw<PageRow[]>`
    SELECT id, ${sql.written} AS at,
           position(${JSON.stringify(userId)} IN ${sql.body}::text) > 0 AS named
      FROM ${sql.table}
     WHERE (${sql.written}, id) > (${new Date(from.at)}::timestamp, ${from.id}) ${settled}
     ORDER BY ${sql.written}, id LIMIT ${pageSize}`
}

async function removeNamed(
  tx: Tx,
  table: MentionTable,
  userId: string,
  page: PageRow[]
): Promise<void> {
  const ids = page.filter((row) => row.named).map((row) => row.id)
  const sql = names(table)
  for (let at = 0; at < ids.length; at += ROW_BATCH) {
    const rows = await tx.$queryRaw<MentionRow[]>`
      SELECT id, ${sql.owner} AS owner, ${sql.channel} AS channel, ${sql.body} AS body
        FROM ${sql.table} WHERE id = ANY(${ids.slice(at, at + ROW_BATCH)}::text[])
       ORDER BY id FOR UPDATE`
    await removeFromRows(tx, table, userId, rows)
  }
}

async function removeFromRows(
  tx: Tx,
  { table, column, ownerColumn }: MentionTable,
  userId: string,
  rows: MentionRow[]
): Promise<void> {
  const named = new Map(rows.map((row) => [row.id, strings(row.body)]))
  const candidates = new Set([...named.values()].flatMap((values) => [...values]))
  candidates.delete(userId)
  const others = new Set(
    (
      await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "User" WHERE id = ANY(${[...candidates]}::text[])`
    ).map((row) => row.id)
  )

  const alone: string[] = []
  for (const row of rows) {
    const { id, owner, body } = row
    const owned = owner === userId
    const kept = fieldsOfOthers(row, userId)
    const aboutOther =
      (owner !== null && !owned) ||
      [...(named.get(id) ?? [])].some((value) => others.has(value))
    if (!aboutOther) {
      alone.push(id)
      continue
    }
    // The member's own row loses every text that is not known to be about the other one.
    const rest = owned
      ? withoutMentions(
          body,
          (text, key) => !others.has(text) && !(key && kept.has(key)),
          (key) => key === userId
        )
      : withoutMentions(body, (text) => text === userId)
    await rewrite(tx, table, column, id, rest)
    if (owned && ownerColumn)
      await tx.$executeRaw`UPDATE ${Prisma.raw(`"${table}"`)} SET user_id = NULL WHERE id = ${id}`
  }
  if (alone.length > 0)
    await tx.$executeRaw`DELETE FROM ${Prisma.raw(`"${table}"`)} WHERE id = ANY(${alone}::text[])`
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The one place an address is written into JSON: mail queued about guardians and photos. */
const MAIL_CHANNELS = [
  'email.guardian-invitation',
  'email.guardian-consent-confirmation',
  'email.guardian-consent-revoked',
  'email.guardian-consent-aged-out',
  'email.guardian-silhouette-flag',
]

/** The queued mail that names an address, as one search found it. */
export type AddressMentions = { address: string; ids: string[]; since: Date }

/** Searches all queued mail for the address. It can take a while, so it holds no lock. */
export async function findAddressMentions(
  db: Pick<Tx, '$queryRaw'>,
  address: string
): Promise<AddressMentions> {
  const since = new Date(Date.now() - WRITE_MARGIN_MS)
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT id FROM "EventEnvelope"
     WHERE channel = ANY(${MAIL_CHANNELS}::text[])
       AND position(lower(${address}) IN lower(payload::text)) > 0`
  return { address, ids: rows.map((row) => row.id), since }
}

/**
 * Removes the member's address from queued mail (guardian invitations, consent and photo
 * notices), other members' included: from the rows the search found and from those written since.
 * It runs while the address is still known. A guardian link token carries the invited address in
 * encoded form, so a row that names the address loses its link as well.
 */
export async function removeAddressMentions(
  tx: Tx,
  { address, ids, since }: AddressMentions
): Promise<void> {
  const rows = await tx.$queryRaw<{ id: string; body: Prisma.JsonValue }[]>`
    SELECT id, payload AS body FROM "EventEnvelope"
     WHERE (id = ANY(${ids}::text[]) OR created_at >= ${since})
       AND channel = ANY(${MAIL_CHANNELS}::text[])
       AND position(lower(${address}) IN lower(payload::text)) > 0`
  // Bounded on both sides, so `ann@example.com` never matches inside `joann@example.com`.
  const named = new RegExp(`(?<![\\w.%+-])${escapeRegExp(address)}(?![\\w-]|\\.\\w)`, 'i')
  for (const row of rows) {
    if (![...strings(row.body)].some((text) => named.test(text))) continue
    await rewrite(
      tx,
      'EventEnvelope',
      'payload',
      row.id,
      withoutMentions(
        row.body,
        (text) => named.test(text) || text.includes('/guardian/accept?token=')
      )
    )
  }
}
