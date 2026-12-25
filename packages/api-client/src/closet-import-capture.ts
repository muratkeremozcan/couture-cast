import {
  CLOSET_IMPORT_CONFIRM_PATH,
  CLOSET_IMPORT_LIFETIME_MS,
  CLOSET_IMPORT_REVIEW_PATH,
  CLOSET_IMPORT_SOURCES_PATH,
  closetImportConfirmResponseSchema,
  closetImportReviewResponseSchema,
  closetImportSourcesResponseSchema,
  type ClosetImportConfirmation,
  type ClosetImportFailureCode,
  type ClosetImportResult,
  type ClosetImportReview,
  type ClosetImportSelection,
  type ClosetImportSourceId,
  type ClosetImportSourceKind,
  type ClosetImportSources,
  type FlatLayTags,
  type UploadAttemptSession,
} from './contracts/http'
import {
  CaptureRequestError,
  createCaptureRequest,
  type CaptureTicket,
} from './capture-request'

export type ClosetImportError =
  | 'unavailable'
  | 'expired'
  | 'saveFailed'
  | 'signedOut'
  | 'consentRequired'

type Candidate = ClosetImportReview['candidates'][number]
type SavedGarment = Extract<ClosetImportResult, { status: 'saved' }>['garment']

export type ClosetImportRow = Candidate & {
  /** Place in the draft, from 0. It does not shift when another row is removed. */
  position: number
  selected: boolean
  /** The member's own photo, base64, for a piece the source has no image of. */
  photo: string | null
  /** True while a picked photo is being read. No save starts until it settles. */
  preparing?: boolean
  status: 'editing' | 'sending' | 'saved' | 'unresolved' | 'failed'
  failure?: ClosetImportFailureCode
}

export type ClosetImportState = {
  phase: 'closed' | 'loading' | 'review' | 'saving' | 'retry'
  sourceKind?: ClosetImportSourceKind
  rows: readonly ClosetImportRow[]
  error?: ClosetImportError
}

type Platform = {
  isCurrent: (session: UploadAttemptSession) => boolean
  review: (
    ticket: CaptureTicket,
    sourceId: ClosetImportSourceId
  ) => Promise<ClosetImportReview>
  confirm: (
    ticket: CaptureTicket,
    selection: ClosetImportSelection
  ) => Promise<{ confirmation: ClosetImportConfirmation; token: string }>
  onCommitted: (garment: SavedGarment, token: string) => void
  onComplete: () => void
}

const CLOSED: ClosetImportState = { phase: 'closed', rows: [] }

function importError(error: unknown, fallback: ClosetImportError): ClosetImportError {
  if (!(error instanceof CaptureRequestError)) return fallback
  if (error.code === 'IMPORT_INVALID') return 'expired'
  if (error.code === 'IMPORT_DISABLED') return 'unavailable'
  // The auth guard and the upload guard word this refusal differently.
  if (error.status === 403) return 'consentRequired'
  if (error.status === 401) return 'signedOut'
  return fallback
}

/** True when the server may have saved pieces, or can still save them, after this error. */
function ambiguousSave(error: unknown) {
  if (!(error instanceof CaptureRequestError)) return true
  if (error.code === 'IMPORT_DISABLED') return false
  return error.status >= 500 || error.status === 408 || error.status === 429
}

function hasImage({ preview, photo }: Pick<ClosetImportRow, 'preview' | 'photo'>) {
  return preview !== null || photo !== null
}

/** A row the next save sends. `sending` never waits here: every answer moves it on. */
function isPending({ status, failure, selected }: ClosetImportRow) {
  if (status === 'editing') return selected
  return (
    status === 'unresolved' || (status === 'failed' && failure === 'IMPORT_SAVE_FAILED')
  )
}

/** A row the member can still change: never sent, or refused only for its photo. */
export function isClosetImportRowOpen({ status }: ClosetImportRow) {
  return status === 'editing'
}

function settledRow(row: ClosetImportRow, result: ClosetImportResult): ClosetImportRow {
  if (result.status === 'saved') return { ...row, status: 'saved', failure: undefined }
  if (result.status === 'in_progress')
    return { ...row, status: 'unresolved', failure: undefined }
  if (result.code === 'IMPORT_PHOTO_INVALID') {
    // Nothing was reserved for this key, so the member can choose another photo.
    return {
      ...row,
      status: 'editing',
      photo: null,
      selected: false,
      failure: result.code,
    }
  }
  return { ...row, status: 'failed', failure: result.code }
}

export function createClosetImportClient(
  baseUrl: () => string,
  bearer: (session: UploadAttemptSession) => string | null | Promise<string | null>
) {
  const request = createCaptureRequest(baseUrl, bearer)
  return {
    async sources(ticket: CaptureTicket): Promise<ClosetImportSources['sources']> {
      const { payload } = await request(ticket, CLOSET_IMPORT_SOURCES_PATH)
      return closetImportSourcesResponseSchema.parse(payload).sources
    },
    async review(ticket: CaptureTicket, sourceId: ClosetImportSourceId) {
      return closetImportReviewResponseSchema.parse(
        (await request(ticket, CLOSET_IMPORT_REVIEW_PATH, JSON.stringify({ sourceId })))
          .payload
      )
    },
    async confirm(ticket: CaptureTicket, selection: ClosetImportSelection) {
      const { payload, token } = await request(
        ticket,
        CLOSET_IMPORT_CONFIRM_PATH,
        JSON.stringify(selection)
      )
      return { confirmation: closetImportConfirmResponseSchema.parse(payload), token }
    },
  }
}

/** Owns the open draft: its previews, its deadline and the outcome of every row. */
export class ClosetImportCapture {
  private ticket: CaptureTicket | null = null
  private deadline: ReturnType<typeof setTimeout> | undefined
  private expiresAt = 0
  /** The latest photo pick of each row; an older one that finishes later is ignored. */
  private latestPick = 0
  private readonly picks = new Map<string, number>()
  state: ClosetImportState = CLOSED

  constructor(
    private readonly platform: Platform,
    private readonly notify: (state: ClosetImportState) => void
  ) {}

  private publish(state: ClosetImportState, notify = true) {
    this.state = state
    if (notify) this.notify(state)
  }

  /** Aborts any request and discards the draft, its previews and its tokens. */
  reset(notify = true, error?: ClosetImportError) {
    this.ticket?.abort.abort()
    this.ticket = null
    clearTimeout(this.deadline)
    this.deadline = undefined
    this.expiresAt = 0
    this.picks.clear()
    this.publish(error ? { ...CLOSED, error } : CLOSED, notify)
  }

  private isActive(ticket: CaptureTicket) {
    return this.ticket === ticket && this.platform.isCurrent(ticket.session)
  }

  private expire() {
    if (this.state.phase !== 'saving') return this.reset(true, 'expired')
    // The server may already own these saves. Keep the request, so its answer still reaches the
    // closet, and drop everything needed to show or send the draft again.
    this.deadline = undefined
    this.expiresAt = 0
    this.publish({ ...this.state, rows: [] })
  }

  async open(session: UploadAttemptSession, sourceId: ClosetImportSourceId) {
    this.reset()
    const ticket = { session, abort: new AbortController() }
    this.ticket = ticket
    this.publish({ phase: 'loading', rows: [] })
    try {
      const draft = await this.platform.review(ticket, sourceId)
      if (!this.isActive(ticket)) return
      this.expiresAt = Math.min(
        Date.parse(draft.expiresAt),
        Date.now() + CLOSET_IMPORT_LIFETIME_MS
      )
      if (this.expiresAt <= Date.now()) return this.reset(true, 'expired')
      this.deadline = setTimeout(() => this.expire(), this.expiresAt - Date.now())
      this.publish({
        phase: 'review',
        sourceKind: draft.sourceKind,
        rows: draft.candidates.map((candidate, position) => ({
          ...candidate,
          position,
          photo: null,
          status: 'editing',
          // A likely duplicate and a piece without an image each need the member's own choice.
          selected: candidate.preview !== null && candidate.possibleMatches.length === 0,
        })),
      })
    } catch (error) {
      if (this.isActive(ticket)) this.reset(true, importError(error, 'unavailable'))
    }
  }

  /** Applies a member's change to one row that is still open. */
  private change(
    id: string,
    update: (row: ClosetImportRow) => ClosetImportRow | null
  ): void {
    const { phase, rows } = this.state
    if (phase !== 'review' && phase !== 'retry') return
    if (Date.now() >= this.expiresAt) return this.reset(true, 'expired')
    this.publish({
      ...this.state,
      rows: rows.flatMap((row) => {
        if (row.id !== id || !isClosetImportRowOpen(row)) return [row]
        const next = update(row)
        return next ? [next] : []
      }),
    })
  }

  remove(id: string) {
    this.change(id, () => null)
  }

  setTags(id: string, tags: FlatLayTags) {
    this.change(id, (row) => ({ ...row, tags }))
  }

  setSelected(id: string, selected: boolean) {
    this.change(id, (row) => ({ ...row, selected: selected && hasImage(row) }))
  }

  setPhoto(id: string, photo: string) {
    this.change(id, (row) =>
      row.preview === null
        ? {
            ...row,
            photo,
            selected: true,
            failure: undefined,
            preparing: false,
          }
        : row
    )
  }

  /** Marks a photo the device could not prepare. The member can choose another. */
  rejectPhoto(id: string) {
    this.change(id, (row) =>
      row.preview === null
        ? {
            ...row,
            photo: null,
            selected: false,
            failure: 'IMPORT_PHOTO_INVALID',
            preparing: false,
          }
        : row
    )
  }

  /** Reads a picked photo into its row. The row's latest pick wins. */
  async addPhoto(id: string, read: () => Promise<string>) {
    if (!this.acceptsPhoto(id)) return
    const pick = ++this.latestPick
    this.picks.set(id, pick)
    this.change(id, (row) => ({ ...row, preparing: true, failure: undefined }))
    const photo = await read().catch(() => null)
    if (this.picks.get(id) !== pick) return
    this.picks.delete(id)
    if (photo === null) this.rejectPhoto(id)
    else this.setPhoto(id, photo)
  }

  get isPreparing() {
    return this.state.rows.some(({ preparing }) => preparing === true)
  }

  /** Whether the open draft still holds this row and takes a photo for it. */
  acceptsPhoto(id: string) {
    return (
      this.ticket !== null &&
      this.isActive(this.ticket) &&
      this.state.rows.some(
        (row) => row.id === id && row.preview === null && isClosetImportRowOpen(row)
      )
    )
  }

  get pendingCount() {
    return this.state.rows.filter(isPending).length
  }

  async save() {
    const { phase, rows } = this.state
    const ticket = this.ticket
    if (!ticket || !this.isActive(ticket) || (phase !== 'review' && phase !== 'retry'))
      return
    if (Date.now() >= this.expiresAt) return this.reset(true, 'expired')
    const pending = rows.filter(isPending)
    if (!pending.length || this.isPreparing) return
    // A sent row is locked, so a retry repeats its first payload under the same key.
    const items = pending.map(({ id, token, tags, photo }) => ({
      id,
      token,
      tags,
      ...(photo !== null && { photo }),
    }))
    const sentIds = new Set(items.map(({ id }) => id))
    this.publish({
      ...this.state,
      phase: 'saving',
      error: undefined,
      rows: rows.map((row) =>
        sentIds.has(row.id) ? { ...row, status: 'sending' } : row
      ),
    })

    let answer: Awaited<ReturnType<Platform['confirm']>>
    try {
      answer = await this.platform.confirm(ticket, { items })
    } catch (error) {
      if (!this.isActive(ticket)) return
      if (Date.now() >= this.expiresAt) return this.reset(true, 'expired')
      if (!ambiguousSave(error)) return this.reset(true, importError(error, 'saveFailed'))
      this.publish({
        ...this.state,
        phase: 'retry',
        error: 'saveFailed',
        rows: this.state.rows.map((row) =>
          row.status === 'sending' ? { ...row, status: 'unresolved' } : row
        ),
      })
      return
    }
    if (this.isActive(ticket))
      this.settle(sentIds, answer.confirmation.results, answer.token)
  }

  private settle(
    sentIds: ReadonlySet<string>,
    results: readonly ClosetImportResult[],
    token: string
  ) {
    const byId = new Map(results.map((result) => [result.id, result]))
    const saved = results.flatMap((result) =>
      result.status === 'saved' ? [result.garment] : []
    )
    const ended = results.some(
      (result) => result.status === 'failed' && result.code === 'IMPORT_DRAFT_ENDED'
    )
    const expired = ended || Date.now() >= this.expiresAt
    const rows = this.state.rows.map((row): ClosetImportRow => {
      if (row.status !== 'sending') return row
      const result = byId.get(row.id)
      // An answer that leaves a sent row out says nothing about it, so the retry asks again.
      return result ? settledRow(row, result) : { ...row, status: 'unresolved' }
    })
    // Judged by what was sent, because an expired draft no longer holds its rows.
    const complete =
      [...sentIds].every((id) => byId.get(id)?.status === 'saved') &&
      !rows.some(({ status }) => status === 'unresolved' || status === 'failed')
    if (complete) this.reset()
    else if (expired) this.reset(true, 'expired')
    else this.publish({ ...this.state, phase: 'retry', error: 'saveFailed', rows })
    for (const garment of saved) this.platform.onCommitted(garment, token)
    if (complete) this.platform.onComplete()
  }
}
