// Story 8.17 owner: the account deletion calls web and mobile share, with one reading of every
// answer, a lost one included.
import {
  ACCOUNT_DELETION_CODE_REQUIRED,
  accountDeletionNoticeResponseSchema,
  accountDeletionReceiptResponseSchema,
  accountDeletionStatusResponseSchema,
  type AccountDeletionReceiptResponse,
  type AccountDeletionStatusResponse,
  type AccountDeletionSubscription,
} from './contracts/http/account-deletion'
import type { DefaultApi } from './generated'
import { errorResponse } from './http-response'
import { withRequestDeadline } from './request-deadline'

type DeletionApi = Pick<
  DefaultApi,
  | 'apiV1AccountDeletionGet'
  | 'apiV1AccountDeletionPost'
  | 'apiV1AccountDeletionStatusPost'
>

const READ_DEADLINE_MS = 8_000
/** Past the 25 seconds one API request may run, so an answer still on its way is not cut off. */
const REQUEST_DEADLINE_MS = 30_000

export async function fetchAccountDeletionNotice(
  api: DeletionApi,
  signal?: AbortSignal
): Promise<AccountDeletionSubscription> {
  const response = await withRequestDeadline(READ_DEADLINE_MS, [signal], (deadline) =>
    api.apiV1AccountDeletionGet({ signal: deadline })
  )
  return accountDeletionNoticeResponseSchema.parse(response).subscription
}

export type AccountDeletionStatusOutcome =
  | { kind: 'found'; status: AccountDeletionStatusResponse }
  | { kind: 'unknown' }
  | { kind: 'unavailable' }

export async function readAccountDeletionStatus(
  api: DeletionApi,
  reference: string,
  signal?: AbortSignal
): Promise<AccountDeletionStatusOutcome> {
  try {
    const response = await withRequestDeadline(READ_DEADLINE_MS, [signal], (deadline) =>
      api.apiV1AccountDeletionStatusPost(
        { accountDeletionInput: { reference } },
        { signal: deadline }
      )
    )
    return { kind: 'found', status: accountDeletionStatusResponseSchema.parse(response) }
  } catch (error) {
    const status = errorResponse(error)?.status
    // 400: the link was cut short, so it names no deletion either.
    return { kind: status === 404 || status === 400 ? 'unknown' : 'unavailable' }
  }
}

export type AccountDeletionOutcome =
  | { kind: 'accepted'; receipt: AccountDeletionReceiptResponse }
  | { kind: 'code_required' }
  /** The reference is taken; the caller creates another one and sends again. */
  | { kind: 'reference_taken' }
  | { kind: 'unavailable' }

/**
 * Sends the request. Once accepted, the identity is gone and the same bearer answers 401, so an
 * answer that never arrived is looked up by the reference this device created: found means the
 * account is already being deleted, and only an unknown reference may be sent again.
 */
export async function submitAccountDeletion(
  api: DeletionApi,
  reference: string
): Promise<AccountDeletionOutcome> {
  try {
    const response = await withRequestDeadline(REQUEST_DEADLINE_MS, [], (signal) =>
      api.apiV1AccountDeletionPost({ accountDeletionInput: { reference } }, { signal })
    )
    return {
      kind: 'accepted',
      receipt: accountDeletionReceiptResponseSchema.parse(response),
    }
  } catch (error) {
    const response = errorResponse(error)
    if (response?.status === 403 && (await refusalCode(response)) !== null)
      return { kind: 'code_required' }
    if (response?.status === 409) return { kind: 'reference_taken' }
    const stored = await readAccountDeletionStatus(api, reference)
    return stored.kind === 'found'
      ? { kind: 'accepted', receipt: { reference, ...stored.status } }
      : { kind: 'unavailable' }
  }
}

async function refusalCode(response: Response): Promise<string | null> {
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => null)
  return body &&
    typeof body === 'object' &&
    'code' in body &&
    body.code === ACCOUNT_DELETION_CODE_REQUIRED
    ? ACCOUNT_DELETION_CODE_REQUIRED
    : null
}

/**
 * Where both apps keep the deletions they have sent: web under one key per reference with this
 * prefix, mobile as one list, because a keychain cannot name its keys. Two members of a shared
 * device can each have one.
 */
export const PENDING_DELETION_KEY = 'couturecast.pending-deletion'

/**
 * A deletion this device sent, written before the request leaves. The answer can be lost with the
 * page or the app, and by then the account can no longer sign in, so only this finds the status
 * link again and names whose data to clear here.
 */
export type PendingDeletion = {
  reference: string
  /** The app member, who owns what this device stored. */
  owner: string
  /** The sign-in identity, which tells this session from a later one. */
  principal: string
  sentAt: number
  /** The member has seen the receipt; only the clean-up of this device is left. */
  shown?: true
}

const isPendingDeletion = (value: unknown): value is PendingDeletion => {
  const record = value as Partial<PendingDeletion> | null | undefined
  return (
    typeof record?.reference === 'string' &&
    typeof record.owner === 'string' &&
    record.owner !== '' &&
    typeof record.principal === 'string' &&
    typeof record.sentAt === 'number'
  )
}

/** The records in one stored value, a single one or a list. Anything else in it is left out. */
export function parsePendingDeletions(raw: string | null): PendingDeletion[] {
  if (raw === null) return []
  try {
    const value: unknown = JSON.parse(raw)
    return (Array.isArray(value) ? value : [value]).filter(isPendingDeletion)
  } catch {
    return []
  }
}

/** Longer than a request may run, so a reference still unknown after it was never accepted. */
const PENDING_DELETION_WINDOW_MS = 2 * 60 * 1000
const PENDING_DELETION_POLL_MS = 3_000

export type PendingDeletionOutcome =
  | { kind: 'accepted'; receipt: AccountDeletionReceiptResponse }
  /** The server never took it: the account is still there. */
  | { kind: 'never_accepted' }
  /** Nobody answered; the next start asks again. */
  | { kind: 'unknown' }

/** What became of a sent deletion. Asks again while the request may still be on its way. */
export async function settlePendingDeletion(
  api: DeletionApi,
  pending: PendingDeletion
): Promise<PendingDeletionOutcome> {
  for (;;) {
    const answer = await readAccountDeletionStatus(api, pending.reference)
    if (answer.kind === 'found')
      return {
        kind: 'accepted',
        receipt: { reference: pending.reference, ...answer.status },
      }
    const age = Date.now() - pending.sentAt
    if (age < 0 || age >= PENDING_DELETION_WINDOW_MS)
      return { kind: answer.kind === 'unknown' ? 'never_accepted' : 'unknown' }
    await new Promise((resolve) => setTimeout(resolve, PENDING_DELETION_POLL_MS))
  }
}

/**
 * Whether a storage key or file name belongs to this member. Names carry the id plain or percent
 * encoded, sometimes more than once, and always between separators, so an id that merely starts
 * with this one belongs to somebody else.
 */
export function storageKeyNames(key: string, owner: string): boolean {
  const id = owner.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const named = new RegExp(`(?<![\\w-])${id}(?![\\w-])`)
  for (let text = key; ; ) {
    if (named.test(text)) return true
    let decoded: string
    try {
      decoded = decodeURIComponent(text)
    } catch {
      return false
    }
    if (decoded === text) return false
    text = decoded
  }
}
