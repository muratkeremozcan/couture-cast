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
