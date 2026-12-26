// Story 8.17 owner: rows that name a member inside JSON, where no foreign key can reach them.
import { Prisma } from '@prisma/client'

type Tx = Prisma.TransactionClient
type JsonTable = 'EventEnvelope' | 'telemetry_events' | 'JobFailure'

const MENTION_TABLES: readonly {
  table: JsonTable
  column: string
  ownerColumn: boolean
}[] = [
  { table: 'EventEnvelope', column: 'payload', ownerColumn: true },
  { table: 'telemetry_events', column: 'properties', ownerColumn: true },
  { table: 'JobFailure', column: 'job_data', ownerColumn: false },
]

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
  drop: (text: string) => boolean
): Prisma.JsonValue {
  if (Array.isArray(value))
    return value
      .filter((entry) => !(typeof entry === 'string' && drop(entry)))
      .map((entry) => withoutMentions(entry, drop))
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([key, entry]) => !drop(key) && !(typeof entry === 'string' && drop(entry))
        )
        .map(([key, entry]) => [key, withoutMentions(entry, drop)])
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
 * Removes the member's id from event, telemetry and failed-job JSON, matching whole strings only,
 * so an id that merely starts with this one never matches. A row that names nobody else goes. A
 * row that also belongs to or names another member stays, without this member's value.
 */
export async function removeMemberMentions(tx: Tx, userId: string): Promise<void> {
  const quoted = JSON.stringify(userId)
  for (const { table, column, ownerColumn } of MENTION_TABLES) {
    const rows = await tx.$queryRaw<MentionRow[]>`
      SELECT id, ${ownerColumn ? Prisma.raw('user_id') : Prisma.raw('NULL::text')} AS owner,
             ${Prisma.raw(`"${column}"`)} AS body
        FROM ${Prisma.raw(`"${table}"`)}
       WHERE position(${quoted} IN ${Prisma.raw(`"${column}"`)}::text) > 0`
    if (rows.length === 0) continue

    const named = new Map(rows.map((row) => [row.id, strings(row.body)]))
    const candidates = new Set<string>()
    for (const values of named.values())
      for (const value of values) if (value !== userId) candidates.add(value)
    const others = new Set(
      (
        await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "User" WHERE id = ANY(${[...candidates]}::text[])`
      ).map((row) => row.id)
    )

    const alone: string[] = []
    for (const row of rows) {
      const ownedByOther = row.owner !== null && row.owner !== userId
      const namesOther = [...(named.get(row.id) ?? [])].some((value) => others.has(value))
      if (ownedByOther || namesOther)
        await rewrite(
          tx,
          table,
          column,
          row.id,
          withoutMentions(row.body, (text) => text === userId)
        )
      else alone.push(row.id)
    }
    if (alone.length > 0)
      await tx.$executeRaw`DELETE FROM ${Prisma.raw(`"${table}"`)} WHERE id = ANY(${alone}::text[])`
  }
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Removes the member's address from other members' queued mail (guardian invitations, consent and
 * photo notices). It runs while the address is still known, and only over `email.*` channels, the
 * one place an address is written into JSON. A guardian link token carries the invited address in
 * encoded form, so a row that names the address loses its link as well.
 */
export async function removeAddressMentions(
  tx: Tx,
  userId: string,
  address: string
): Promise<void> {
  const rows = await tx.$queryRaw<MentionRow[]>`
    SELECT id, user_id AS owner, payload AS body FROM "EventEnvelope"
     WHERE channel LIKE 'email.%' AND user_id IS DISTINCT FROM ${userId}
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
