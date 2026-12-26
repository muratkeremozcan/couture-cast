// Story 8.17 owner: rows that name a member inside JSON, where no foreign key can reach them.
import { Prisma } from '@prisma/client'

type Tx = Prisma.TransactionClient
type JsonTable = 'EventEnvelope' | 'telemetry_events' | 'JobFailure'

type MentionTable = { table: JsonTable; column: string; ownerColumn: boolean }

const MENTION_TABLES: readonly MentionTable[] = [
  { table: 'EventEnvelope', column: 'payload', ownerColumn: true },
  { table: 'telemetry_events', column: 'properties', ownerColumn: true },
  { table: 'JobFailure', column: 'job_data', ownerColumn: false },
]

/** Rows are read a batch at a time: one member can have many events. */
const ROW_BATCH = 500

type MentionRow = { id: string; owner: string | null; body: Prisma.JsonValue }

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
  drop: (text: string) => boolean,
  dropKey = drop
): Prisma.JsonValue {
  if (Array.isArray(value))
    return value
      .filter((entry) => !(typeof entry === 'string' && drop(entry)))
      .map((entry) => withoutMentions(entry, drop, dropKey))
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([key, entry]) => !dropKey(key) && !(typeof entry === 'string' && drop(entry))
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
 * Removes the member from event, telemetry and failed-job rows: the rows they own, and the rows
 * whose JSON names them. Ids match whole strings only, so one that merely starts with this one
 * never matches. A row about nobody else goes. A row that belongs to or names another member stays
 * for them, without this member's id. If this member owned it, it loses its owner and every text
 * that does not name the other member, because whatever else it says is about this one.
 */
export async function removeMemberMentions(tx: Tx, userId: string): Promise<void> {
  for (const table of MENTION_TABLES)
    for (let after = ''; ; ) {
      const rows = await mentioningRows(tx, table, userId, after)
      const last = rows.at(-1)
      if (!last) break
      after = last.id
      await removeFromRows(tx, table, userId, rows)
    }
}

function mentioningRows(
  tx: Tx,
  { table, column, ownerColumn }: MentionTable,
  userId: string,
  after: string
) {
  const [name, body] = [Prisma.raw(`"${table}"`), Prisma.raw(`"${column}"`)]
  const owner = ownerColumn ? Prisma.raw('user_id') : Prisma.raw('NULL::text')
  return tx.$queryRaw<MentionRow[]>`
    SELECT id, ${owner} AS owner, ${body} AS body FROM ${name}
     WHERE id > ${after}
       AND (${owner} = ${userId} OR position(${JSON.stringify(userId)} IN ${body}::text) > 0)
     ORDER BY id LIMIT ${ROW_BATCH}`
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
  for (const { id, owner, body } of rows) {
    const owned = owner === userId
    const aboutOther =
      (owner !== null && !owned) ||
      [...(named.get(id) ?? [])].some((value) => others.has(value))
    if (!aboutOther) {
      alone.push(id)
      continue
    }
    const kept = owned
      ? withoutMentions(
          body,
          (text) => !others.has(text),
          (key) => key === userId
        )
      : withoutMentions(body, (text) => text === userId)
    await rewrite(tx, table, column, id, kept)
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
/** Longer than any transaction may run, so a row still being written during the search is newer. */
const WRITE_MARGIN_MS = 5 * 60 * 1000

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
