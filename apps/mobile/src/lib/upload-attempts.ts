// Learning path Step 58: Image uploads straight to storage.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#image-uploads-straight-to-storage
//
// The mobile counterpart of `apps/web/src/lib/upload-attempts.ts`. Mobile requests fail two
// ways: the generated client throws a `ResponseError`, and the garment modal's own `fetch`
// hands back a `Response` that is not ok. Both carry the API's status and error code.
import { useEffect } from 'react'
import {
  DirectUploadAttemptRegistry,
  isTerminalUploadStatus,
  uploadAttemptEnding,
  type UploadAttemptEnding,
  isUploadInProgressCode,
  UPLOAD_IN_PROGRESS_USER_MESSAGE,
  type DirectUploadAttempts,
  type DirectUploadSteps,
  type UploadAttemptSession,
} from '@couture/api-client/contracts/http'
import { isHttpResponse, ResponseError } from '@couture/api-client'
import { mobileApplicationUserId, subscribeMobileApplicationUser } from './mobile-auth'
import { randomUuidV4 } from './uuid'

/** What the API answered to a failed allocate or commit: its status and error code. */
export type UploadFailure = { status: number; code: string | null }

/**
 * Each flow turns a failed request into its own error (with its own wording) before it reaches
 * the caller. The answer's status and code ride along here, keyed on that surfaced error, so the
 * attempt runner can still tell "bytes missing" and "this attempt is over" apart from a fault a
 * retry can fix.
 */
const failures = new WeakMap<object, UploadFailure>()

function errorCodeOf(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null
  const payload = body as { error?: unknown; code?: unknown; message?: unknown }
  if (payload.error && typeof payload.error === 'object') {
    const nested = (payload.error as { code?: unknown }).code
    if (typeof nested === 'string') return nested
  }
  if (typeof payload.code === 'string') return payload.code
  return typeof payload.message === 'string' ? payload.message : null
}

function failedResponseOf(raw: unknown): Response | null {
  if (raw instanceof ResponseError) return raw.response
  // Story 6.15c: SDK 56's expo/fetch responses are not instances of the global Response.
  if (isHttpResponse(raw) && !raw.ok) return raw
  return null
}

/** The status and code of a failed API answer; null for a network fault, abort or parse error. */
export async function readUploadFailure(raw: unknown): Promise<UploadFailure | null> {
  const response = failedResponseOf(raw)
  if (!response) return null
  let code: string | null = null
  try {
    // A clone, so the caller's own error conversion can still read the body.
    code = errorCodeOf(await response.clone().json())
  } catch {
    code = null
  }
  return { status: response.status, code }
}

/**
 * Converts a failed step into the flow's own error and throws it, remembering the API's status
 * and code on it first. A commit that met another commit of the same upload still publishing
 * reads as a plain "try again" to the member: the attempt stays open for that retry.
 */
export async function throwUploadStepError<TRaw>(
  raw: TRaw,
  convert: (raw: TRaw) => Promise<Error>
): Promise<never> {
  const failure = await readUploadFailure(raw)
  const surfaced = await convert(raw)
  if (failure) {
    failures.set(surfaced, failure)
    if (isUploadInProgressCode(failure.code))
      surfaced.message = UPLOAD_IN_PROGRESS_USER_MESSAGE
  }
  throw surfaced
}

/** The API status and code associated with a surfaced error. */
export function uploadFailureOf(error: unknown): UploadFailure | undefined {
  return typeof error === 'object' && error ? failures.get(error) : undefined
}

function isBytesMissing(error: unknown): boolean {
  const failure = uploadFailureOf(error)
  return failure?.status === 409 && failure.code === 'UPLOAD_BYTES_MISSING'
}

/** True when the server ended the attempt, so no retry of it can succeed and it is forgotten. */
export function isTerminalUploadFailure(error: unknown): boolean {
  const failure = uploadFailureOf(error)
  return failure ? isTerminalUploadStatus(failure.status, failure.code) : false
}

/**
 * How the server ended the attempt for good (`session` or `rejected`), or null. The runner starts
 * one fresh attempt on that same Retry or pick; see `shouldRestartUploadAttempt`.
 */
export function uploadFailureEnding(error: unknown): UploadAttemptEnding | null {
  const failure = uploadFailureOf(error)
  return failure ? uploadAttemptEnding(failure.status, failure.code) : null
}

/**
 * Every mobile upload flow's open attempts, scoped to the signed-in account. The account comes
 * from `mobile-auth`, which native-session updates on every verified sign-in, sign-out and auth
 * state change; each change forgets every attempt and fences uploads still under way.
 */
const registry = new DirectUploadAttemptRegistry()
registry.setAccount(mobileApplicationUserId())
subscribeMobileApplicationUser(() => registry.setAccount(mobileApplicationUserId()))

/** A store of open upload attempts whose fresh keys are UUID v4, as the API requires. */
export function createUploadAttempts<TAllocation>(): DirectUploadAttempts<TAllocation> {
  return registry.createStore<TAllocation>(randomUuidV4)
}

/**
 * The signed-in account and session epoch, captured before a picker or camera opens. The photo
 * the picker returns and the confirmation the member gave for it belong to this session: a flow
 * drops them once {@link isUploadSessionCurrent} turns false, resolves the bearer for it
 * ({@link resolveUploadBearer}), and runs the upload under it ({@link runTrackedUpload}).
 */
export function currentUploadSession(): UploadAttemptSession {
  return registry.session()
}

/** False once the account signed out or changed after `session` was captured. */
export function isUploadSessionCurrent(session: UploadAttemptSession): boolean {
  return registry.isCurrent(session)
}

/**
 * The bearer token for the account `session` captured, read by `read` (a wrapper of
 * `resolveMobileAccessToken`) at the moment of the upload: a token a screen captured earlier
 * can belong to the previous account. Refuses with `UploadSessionChangedError` when the
 * signed-in account is no longer the captured one, including a switch that resolving the token
 * itself discovers.
 */
export function resolveUploadBearer<TBearer>(
  session: UploadAttemptSession,
  read: () => TBearer | Promise<TBearer>
): Promise<TBearer> {
  return registry.bearerFor(session, read)
}

/**
 * Calls `onChange` after every account change (sign-in, sign-out, an auth state change that
 * switches accounts). A picker flow clears the photo, the confirmation and anything else bound
 * to the old session there. Pass a stable callback (`useCallback`).
 */
export function useUploadSessionChange(onChange: () => void): void {
  useEffect(() => registry.subscribe(onChange), [onChange])
}

/**
 * Forgets every open attempt of every flow and fences uploads still under way, so the next
 * upload of any photo starts fresh. For sign-out, and for test isolation.
 */
export function forgetAllUploadAttempts(): void {
  registry.forgetAll()
}

/**
 * Runs the attempt `id` names in `store` for the session the flow began under: a first run
 * allocates, uploads and commits; a retry of an attempt that already holds its allocation
 * commits first and re-uploads only when commit reports the bytes missing. The attempt is
 * forgotten on success and on a terminal failure; a network fault, timeout, abort, 5xx or
 * `UPLOAD_IN_PROGRESS` keeps it, with its keys, for the member's retry. A session change while
 * it runs fails it with `UploadSessionChangedError` and keeps nothing.
 */
export function runTrackedUpload<TAllocation, TResult>(
  store: DirectUploadAttempts<TAllocation>,
  session: UploadAttemptSession,
  id: string,
  steps: Omit<DirectUploadSteps<TAllocation, TResult>, 'isBytesMissing'>
): Promise<TResult> {
  return registry.run(store, session, id, steps, {
    isBytesMissing,
    isTerminal: isTerminalUploadFailure,
    ending: uploadFailureEnding,
  })
}

/** Identifies a retry of the same prepared image: same bytes, type, size and framing. */
export function preparedImageFingerprint(image: {
  sha256: string
  fileSizeBytes: number
  mimeType: string
  widthPx: number
  heightPx: number
}): string {
  return [
    image.sha256,
    image.fileSizeBytes,
    image.mimeType,
    image.widthPx,
    image.heightPx,
  ].join(':')
}
