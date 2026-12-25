// Story 6.4 owner: screen-owned drafts, immutable retries, page merge and visibility fences.
import {
  createCommunityCommentInputSchema,
  COMMUNITY_COMMENT_PAGE_SIZE,
  type CommunityComment,
  type CommunityCommentSubmission,
  type CommunityCommentsPage,
  type CommunityReportReason,
  type CreateCommunityCommentInput,
} from './contracts/http/community'
import type { CommunitySyncClient } from './community-sync-client'
import { CommunityRequestSuperseded } from './community-sync-state'
import type { SupportedLocale } from './contracts/http/localization'

export interface CommunityCommentsTransport {
  locate?: CommunitySyncClient['resolve']
  roots(
    postId: string,
    cursor?: string,
    signal?: AbortSignal
  ): Promise<CommunityCommentsPage>
  replies(
    postId: string,
    parentId: string,
    cursor?: string,
    signal?: AbortSignal
  ): Promise<CommunityCommentsPage>
  submissions(
    postId: string,
    cursor?: string,
    signal?: AbortSignal
  ): Promise<{
    items: CommunityCommentSubmission[]
    nextCursor: string | null
  }>
  create(
    postId: string,
    input: CreateCommunityCommentInput
  ): Promise<CommunityCommentSubmission>
  delete(postId: string, commentId: string): Promise<CommunityCommentSubmission>
  report(
    postId: string,
    commentId: string,
    reason: CommunityReportReason
  ): Promise<unknown>
}
export interface CommentDraft {
  body: string
  parentId: string | null
}
export interface CommentThreadState {
  roots: CommunityCommentsPage | null
  replies: Map<string, CommunityCommentsPage>
  submissions: CommunityCommentSubmission[]
  submissionsCursor: string | null
  draft: CommentDraft
  unresolved: CreateCommunityCommentInput | null
  pending: boolean
  loading: boolean
  error: string | null
  announcement: { key: string; id: number } | null
}
/** The first read of an opened thread: when it began, what it lacks and how to repeat it. */
type FirstRead = {
  begunAt: number
  missing: () => boolean
  again: () => Promise<void>
}
function empty(): CommentThreadState {
  return {
    roots: null,
    replies: new Map(),
    submissions: [],
    submissionsCursor: null,
    draft: { body: '', parentId: null },
    unresolved: null,
    pending: false,
    loading: false,
    error: null,
    announcement: null,
  }
}
function mergePage(
  previous: CommunityCommentsPage | null | undefined,
  page: CommunityCommentsPage,
  append: boolean
) {
  if (!append || !previous || previous.snapshot !== page.snapshot) return page
  const map = new Map(previous.items.map((item) => [item.id, item]))
  page.items.forEach((item) => map.set(item.id, item))
  return {
    ...page,
    items: [...map.values()].sort(
      (a, b) => a.publicationSequence - b.publicationSequence
    ),
  }
}

/**
 * A refresh re-reads a fixed number of root or reply pages. When a member loaded more of
 * the same snapshot while it was reading, the cursor that follows those pages replaces
 * the re-read page's and the comments beyond what the re-read reached are appended to
 * it. A comment at or below the highest sequence the re-read page holds was inside the
 * range the refresh read, so the refresh decides whether it still exists. A page the refresh
 * read from another snapshot, or one reloaded from its start, has no cursor that
 * continues the later replies, so the re-read page stands alone. A re-read that reached
 * the end of the list does too, since the server holds nothing beyond it.
 */
function withLaterPages(
  captured: CommunityCommentsPage | undefined,
  current: CommunityCommentsPage | undefined,
  refreshed: CommunityCommentsPage
): CommunityCommentsPage {
  if (
    !captured ||
    !current ||
    current === captured ||
    current.snapshot !== captured.snapshot ||
    current.snapshot !== refreshed.snapshot ||
    !captured.items.every((item) => current.items.some(({ id }) => id === item.id))
  )
    return refreshed
  const seen = new Set(captured.items.map(({ id }) => id))
  if (current.items.every(({ id }) => seen.has(id))) return refreshed
  // A re-read that reached the end of the list leaves nothing beyond it to append.
  if (refreshed.nextCursor === null) return refreshed
  const known = new Set([...seen, ...refreshed.items.map(({ id }) => id)])
  const ceiling = Math.max(
    -Infinity,
    ...refreshed.items.map(({ publicationSequence }) => publicationSequence)
  )
  const later = current.items.filter(
    ({ id, publicationSequence }) => !known.has(id) && publicationSequence > ceiling
  )
  return {
    ...refreshed,
    items: [...refreshed.items, ...later].sort(
      (a, b) => a.publicationSequence - b.publicationSequence
    ),
    nextCursor: current.nextCursor,
  }
}

export class CommunityCommentsState {
  private realtimeHealthy = false

  setRealtimeHealthy(healthy: boolean) {
    const recovered = healthy && !this.realtimeHealthy
    this.realtimeHealthy = healthy
    if (recovered) this.recovery++
    this.emit()
    if (recovered)
      for (const [postId, read] of [...this.failedFirstReads])
        this.readAgain(postId, read)
  }

  private readonly threads = new Map<string, CommentThreadState>()
  private readonly fences = new Map<string, number>()
  private readonly requests = new Map<string, number>()
  /** Public loads that have not answered yet, so a discarded one can be read again. */
  private readonly pendingLoads = new Map<
    string,
    { postId: string; parentId: string | null; append: boolean }
  >()
  /** How many times realtime went from not verified to healthy. */
  private recovery = 0
  /** Threads on screen, by post, for as long as a sheet watches them. */
  private readonly openThreads = new Map<string, number>()
  /**
   * First reads that failed before the page they were opened for arrived.
   * A healthy connection reports changes only, so nothing else would read such a thread
   * again. A refusal the server gave a reason for is never recorded here.
   */
  private readonly failedFirstReads = new Map<string, FirstRead>()
  /** The latest opening of each thread; an earlier one may no longer read or be repeated. */
  private readonly openings = new Map<string, number>()
  private readonly startCursors = new Map<string, string | undefined>()
  private readonly focusTargets = new Map<
    string,
    { commentId: string; parentId: string | null }
  >()
  private readonly publicPages = new Map<string, number>()
  private readonly statusPages = new Map<string, number>()
  private readonly statusesPending = new Map<string, Promise<void>>()
  private readonly listeners = new Set<() => void>()
  private version = 0
  private generation = 0
  private readonly consumedAnnouncements = new Map<string, number>()
  private announcementId = 0
  private session: string | null = null
  constructor(
    private readonly transport: CommunityCommentsTransport,
    private readonly newId: () => string,
    private readonly failureReason: (error: unknown) => string,
    private readonly onUnavailable?: (postId: string) => void
  ) {}
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  getVersion = () => this.version
  private emit() {
    this.version++
    this.listeners.forEach((fn) => fn())
  }
  current(postId: string): CommentThreadState {
    let state = this.threads.get(postId)
    if (!state) {
      state = empty()
      this.threads.set(postId, state)
    }
    return state
  }
  setSession(identity: string | null): void {
    if (this.session === identity) return
    this.session = identity
    this.reset()
  }
  reset(): void {
    this.generation++
    this.threads.clear()
    this.failedFirstReads.clear()
    this.fences.clear()
    this.requests.clear()
    this.statusPages.clear()
    this.startCursors.clear()
    this.focusTargets.clear()
    this.publicPages.clear()
    this.statusesPending.clear()
    this.consumedAnnouncements.clear()
    this.emit()
  }
  evict(postId: string): void {
    this.fences.set(postId, (this.fences.get(postId) ?? 0) + 1)
    this.threads.delete(postId)
    this.failedFirstReads.delete(postId)
    this.onUnavailable?.(postId)
    this.statusPages.delete(postId)
    this.focusTargets.delete(postId)
    for (const key of this.startCursors.keys())
      if (key.startsWith(`${postId}/`)) {
        this.startCursors.delete(key)
        this.publicPages.delete(key)
      }
    this.statusesPending.delete(postId)
    this.emit()
  }
  retireFocus(postId: string): void {
    this.focusTargets.delete(postId)
    for (const key of this.startCursors.keys()) {
      if (key.startsWith(`${postId}/`)) {
        this.startCursors.delete(key)
        this.publicPages.delete(key)
      }
    }
  }
  private ticket(postId: string) {
    const generation = this.generation,
      fence = this.fences.get(postId) ?? 0
    return () =>
      this.generation === generation && (this.fences.get(postId) ?? 0) === fence
  }
  draft(postId: string, draft: Partial<CommentDraft>): void {
    Object.assign(this.current(postId).draft, draft)
    this.emit()
  }
  /**
   * Gives a thread back a transport-uncertain submission that a reset or eviction
   * dropped. Its resend then carries the same mutation ID, which the server accepts at
   * most once. A thread that already owns a submission keeps its own.
   */
  resumeUnresolved(postId: string, input: CreateCommunityCommentInput): void {
    const state = this.current(postId)
    if (state.unresolved || state.pending) return
    state.unresolved = input
    this.emit()
  }
  private announce(state: CommentThreadState, key: string) {
    state.announcement = { key, id: ++this.announcementId }
  }
  private failed(postId: string, state: CommentThreadState, error: unknown): void {
    const reason = this.failureReason(error)
    if (reason === 'not_found') {
      this.evict(postId)
      return
    }
    if (reason === 'signed_out') {
      this.reset()
      return
    }
    const key =
      reason === 'disabled'
        ? 'community.error.disabled'
        : reason === 'rate_limited'
          ? 'community.comments.rateLimited'
          : reason === 'age_gate'
            ? 'community.error.ageGate'
            : 'community.comments.failed'
    if (state.error !== key) this.announce(state, key)
    state.error = key
  }

  /** Repeats a failed first read, once, while its thread is open and still lacks the page. */
  private readAgain(postId: string, read: FirstRead): void {
    this.failedFirstReads.delete(postId)
    if (this.openThreads.has(postId) && read.missing()) void read.again()
  }

  /**
   * Keeps a failed first read for the next recovery. A read that began before the current
   * recovery and failed after it has already missed that recovery, so it is repeated now;
   * the repeat belongs to this recovery, so a lasting failure is not read in a loop.
   */
  private firstReadFailed(postId: string, read: FirstRead): void {
    const failed = this.threads.get(postId)?.error === 'community.comments.failed'
    if (!failed || !read.missing()) return
    if (this.realtimeHealthy && read.begunAt !== this.recovery)
      this.readAgain(postId, read)
    else this.failedFirstReads.set(postId, read)
  }

  consumeAnnouncement(postId: string): CommentThreadState['announcement'] {
    const announcement = this.current(postId).announcement
    if (!announcement || (this.consumedAnnouncements.get(postId) ?? 0) >= announcement.id)
      return null
    this.consumedAnnouncements.set(postId, announcement.id)
    return announcement
  }

  /** Poll only known screening work, serially; failures back off to thirty seconds. */
  watchSubmissions(postId: string): () => void {
    this.openThreads.set(postId, (this.openThreads.get(postId) ?? 0) + 1)
    let valid = this.ticket(postId)
    let cycle = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false,
      busy = false,
      failures = 0
    const schedule = () => {
      if (this.realtimeHealthy) {
        if (timer) clearTimeout(timer)
        timer = undefined
        return
      }
      if (!valid()) {
        if (timer) clearTimeout(timer)
        timer = undefined
        busy = false
        failures = 0
        valid = this.ticket(postId)
        cycle++
      }
      if (
        stopped ||
        !valid() ||
        busy ||
        timer ||
        !this.current(postId).submissions.some(
          (item) => item.status === 'pending_screening'
        )
      )
        return
      const owns = valid
      const scheduledCycle = cycle
      timer = setTimeout(
        () => {
          timer = undefined
          if (
            stopped ||
            this.realtimeHealthy ||
            !owns() ||
            scheduledCycle !== cycle ||
            !this.current(postId).submissions.some(
              (item) => item.status === 'pending_screening'
            )
          )
            return
          busy = true
          void this.statuses(postId).finally(() => {
            if (stopped || !owns() || scheduledCycle !== cycle) return
            busy = false
            failures = this.current(postId).error ? Math.min(failures + 1, 4) : 0
            schedule()
          })
        },
        Math.min(30_000, 3000 * 2 ** failures)
      )
    }
    const unsubscribe = this.subscribe(schedule)
    schedule()
    return () => {
      if (stopped) return
      stopped = true
      if (timer) clearTimeout(timer)
      unsubscribe()
      const watchers = (this.openThreads.get(postId) ?? 1) - 1
      if (watchers > 0) this.openThreads.set(postId, watchers)
      else this.openThreads.delete(postId)
    }
  }

  /** Records a public load until it answers; the returned function forgets this one only. */
  private trackLoad(
    key: string,
    pending: { postId: string; parentId: string | null; append: boolean }
  ): () => void {
    this.pendingLoads.set(key, pending)
    return () => {
      if (this.pendingLoads.get(key) === pending) this.pendingLoads.delete(key)
    }
  }

  private invalidateReads(postId: string, includePrivate = true): void {
    for (const key of this.requests.keys())
      if (key.startsWith(`${postId}/`) && (includePrivate || key !== `${postId}/private`))
        this.requests.set(key, (this.requests.get(key) ?? 0) + 1)
    if (includePrivate) this.statusesPending.delete(postId)
    this.current(postId).loading = false
  }

  private suppress(state: CommentThreadState, id: string): void {
    const tombstone = (item: CommunityComment) =>
      item.id === id ? { ...item, body: null, author: null, unavailable: true } : item
    if (state.roots)
      state.roots = { ...state.roots, items: state.roots.items.map(tombstone) }
    state.replies.forEach((page, key) =>
      state.replies.set(key, { ...page, items: page.items.map(tombstone) })
    )
  }

  private publicIds(state: CommentThreadState): Set<string> {
    return new Set(
      [
        ...(state.roots?.items ?? []),
        ...[...state.replies.values()].flatMap((page) => page.items),
      ].map((item) => item.id)
    )
  }

  private clearReplies(postId: string, state: CommentThreadState): void {
    const rootKey = `${postId}/`
    const privateKey = `${postId}/private`
    for (const key of this.requests.keys()) {
      // Include first expansions that have no accepted reply page yet.
      if (key.startsWith(rootKey) && key !== rootKey && key !== privateKey)
        this.requests.set(key, (this.requests.get(key) ?? 0) + 1)
    }
    state.replies.clear()
  }

  private readPage(
    postId: string,
    parentId: string | null,
    page: CommunityCommentsPage | null | undefined,
    append: boolean,
    signal?: AbortSignal
  ) {
    const cursor = append
      ? (page?.nextCursor ?? undefined)
      : this.startCursors.get(`${postId}/${parentId ?? ''}`)
    if (signal)
      return parentId
        ? this.transport.replies(postId, parentId, cursor, signal)
        : this.transport.roots(postId, cursor, signal)
    return parentId
      ? this.transport.replies(postId, parentId, cursor)
      : this.transport.roots(postId, cursor)
  }

  private reconcileSubmissions(
    state: CommentThreadState,
    items: CommunityCommentSubmission[],
    append: boolean
  ): void {
    const publicIds = this.publicIds(state)
    const map = new Map((append ? state.submissions : []).map((item) => [item.id, item]))
    items.forEach((item) => {
      if (!publicIds.has(item.id)) map.set(item.id, item)
    })
    state.submissions = [...map.values()]
  }

  private ownRequest(postId: string, key: string): () => boolean {
    const valid = this.ticket(postId)
    const request = (this.requests.get(key) ?? 0) + 1
    this.requests.set(key, request)
    return () => valid() && this.requests.get(key) === request
  }

  /** Starts an opening of a thread, which replaces the one before it and its retry. */
  private ownOpening(postId: string): () => boolean {
    this.failedFirstReads.delete(postId)
    const valid = this.ticket(postId)
    const opening = (this.openings.get(postId) ?? 0) + 1
    this.openings.set(postId, opening)
    return () => valid() && this.openings.get(postId) === opening
  }

  private privatePageCount(postId: string): number {
    return this.statusPages.get(postId) ?? 1
  }

  private recordPageCount(
    key: string,
    current: CommunityCommentsPage | null | undefined,
    page: CommunityCommentsPage,
    append: boolean
  ) {
    this.publicPages.set(
      key,
      append && current?.snapshot === page.snapshot
        ? (this.publicPages.get(key) ?? 1) + 1
        : 1
    )
  }

  async load(
    postId: string,
    parentId: string | null = null,
    append = false
  ): Promise<void> {
    const first = !parentId && !append
    if (!first) return this.loadPage(postId, parentId, append)
    const begunAt = this.recovery
    this.retireFocus(postId)
    const owns = this.ownOpening(postId)
    await this.loadPage(postId, parentId, append)
    if (owns())
      this.firstReadFailed(postId, {
        begunAt,
        missing: () => !this.current(postId).roots,
        again: () => this.load(postId),
      })
  }

  private async loadPage(
    postId: string,
    parentId: string | null,
    append: boolean
  ): Promise<void> {
    const state = this.current(postId)
    const key = `${postId}/${parentId ?? ''}`
    const current = parentId ? state.replies.get(parentId) : state.roots
    if (append && !current?.nextCursor) return
    const isCurrent = this.ownRequest(postId, key)
    if (!append) this.startCursors.delete(key)
    if (!parentId && !append) {
      this.clearReplies(postId, state)
    }
    state.loading = true
    state.error = null
    this.emit()
    const untrack = this.trackLoad(key, { postId, parentId, append })
    try {
      const page = await this.readPage(postId, parentId, current, append)
      if (!isCurrent()) return
      this.recordPageCount(key, current, page, append)
      const merged = mergePage(current, page, append)
      if (parentId) state.replies.set(parentId, merged)
      else state.roots = merged
      // Public pages own each published ID. Owner status remains private until refreshed.
      const published = this.publicIds(state)
      state.submissions = state.submissions.filter((item) => !published.has(item.id))
    } catch (error) {
      if (isCurrent()) this.failed(postId, state, error)
    } finally {
      untrack()
      if (isCurrent()) {
        state.loading = false
        this.emit()
      }
    }
  }

  /**
   * Swaps what a refresh re-read into the thread. A reply page expanded while the refresh
   * was reading is newer than anything it could have captured, so it stays. Pages the
   * refresh re-read replace their predecessors, keeping any later page a member loaded
   * onto them meanwhile, root pages included. Pages whose parent left the new roots are
   * dropped, kept or re-read. Comments the member loaded meanwhile are not news to them,
   * so they count as seen.
   */
  private settleRefreshed(
    state: CommentThreadState,
    previousIds: Set<string>,
    captured: {
      roots: CommunityCommentsPage | null
      replies: Map<string, CommunityCommentsPage>
    },
    reread: {
      roots: CommunityCommentsPage
      replies: (readonly [string, CommunityCommentsPage])[]
    }
  ): void {
    const roots = withLaterPages(
      captured.roots ?? undefined,
      state.roots ?? undefined,
      reread.roots
    )
    const rereadParents = new Set(reread.replies.map(([parent]) => parent))
    const parents = new Set(roots.items.map((item) => item.id))
    for (const { id } of state.roots?.items ?? []) previousIds.add(id)
    for (const page of state.replies.values())
      for (const { id } of page.items) previousIds.add(id)
    state.roots = roots
    state.replies = new Map([
      ...[...state.replies].filter(
        ([parent]) => !rereadParents.has(parent) && parents.has(parent)
      ),
      ...reread.replies
        .filter(([parent]) => parents.has(parent))
        .map(
          ([parent, page]) =>
            [
              parent,
              withLaterPages(
                captured.replies.get(parent),
                state.replies.get(parent),
                page
              ),
            ] as const
        ),
    ])
  }

  async refresh(postId: string, signal?: AbortSignal): Promise<void> {
    const state = this.current(postId)
    this.invalidateReads(postId)
    const owner = this.ownRequest(postId, `${postId}/refresh`)
    const focus = this.focusTargets.get(postId)
    const owns = () =>
      owner() && !signal?.aborted && this.focusTargets.get(postId) === focus
    const previousIds = this.publicIds(state)
    const rootsBound =
      this.publicPages.get(`${postId}/`) ??
      Math.max(1, Math.ceil((state.roots?.items.length ?? 0) / 20))
    const capturedRoots = state.roots
    const captured = new Map(state.replies)
    const replyBounds = new Map(
      [...state.replies].map(
        ([parent, page]) =>
          [
            parent,
            this.publicPages.get(`${postId}/${parent}`) ??
              Math.max(1, Math.ceil(page.items.length / 20)),
          ] as const
      )
    )
    // A target's reply page may still be loading when this refresh captures its bounds.
    if (focus?.parentId && !replyBounds.has(focus.parentId))
      replyBounds.set(focus.parentId, 1)
    // Invalidating dropped the answer of any first expansion in flight, and its parent has no captured
    // page, so nothing else would read it again and its Replies button would stay collapsed.
    for (const pending of this.pendingLoads.values())
      if (
        pending.postId === postId &&
        pending.parentId &&
        !replyBounds.has(pending.parentId)
      )
        replyBounds.set(pending.parentId, 1)
    try {
      await this.refreshLocation(postId, owns, signal)
      if (!owns()) throw new CommunityRequestSuperseded()
      const roots = await this.refreshPages(postId, null, rootsBound, signal)
      const replies = await Promise.all(
        [...replyBounds].map(
          async ([parent, bound]) =>
            [parent, await this.refreshPages(postId, parent, bound, signal)] as const
        )
      )
      if (!owns()) throw new CommunityRequestSuperseded()
      this.settleRefreshed(
        state,
        previousIds,
        { roots: capturedRoots, replies: captured },
        { roots, replies }
      )
      state.error = null
      if ([...this.publicIds(state)].some((id) => !previousIds.has(id)))
        this.announce(state, 'community.realtime.newComments')
      this.emit()
      await this.statuses(postId, false, true, signal)
    } catch (error) {
      if (owns()) {
        this.failed(postId, state, error)
        this.emit()
      }
      throw error
    }
  }

  private async refreshLocation(
    postId: string,
    owns: () => boolean,
    signal?: AbortSignal
  ) {
    const focus = this.focusTargets.get(postId)
    if (!focus || !this.transport.locate) return
    const result = await this.transport.locate(
      {
        targets: [
          {
            key: postId,
            postId,
            commentId: focus.commentId,
            ...(focus.parentId ? { parentId: focus.parentId } : {}),
          },
        ],
      },
      signal
    )
    if (!owns()) throw new CommunityRequestSuperseded()
    const target = result.targets[0]
    if (!target || target.status === 'unavailable') {
      this.evict(postId)
      throw new CommunityRequestSuperseded()
    }
    this.startCursors.set(
      `${postId}/`,
      (focus.parentId ? target.parentPageCursor : target.pageCursor) ?? undefined
    )
    if (focus.parentId)
      this.startCursors.set(`${postId}/${focus.parentId}`, target.pageCursor ?? undefined)
  }

  private async refreshPages(
    postId: string,
    parent: string | null,
    bound: number,
    signal?: AbortSignal
  ): Promise<CommunityCommentsPage> {
    let page = await this.readPage(postId, parent, undefined, false, signal)
    for (let index = 1; index < bound && page.nextCursor; index++) {
      const next = await this.readPage(postId, parent, page, true, signal)
      page = mergePage(page, next, true)
    }
    return page
  }

  async loadTarget(
    postId: string,
    location: {
      commentId?: string
      parentId: string | null
      pageCursor: string | null
      parentPageCursor: string | null
    }
  ): Promise<void> {
    if (location.commentId)
      this.focusTargets.set(postId, {
        commentId: location.commentId,
        parentId: location.parentId,
      })
    const begunAt = this.recovery
    const owns = this.ownOpening(postId)
    this.current(postId).error = null
    if (location.parentId) {
      await this.loadLocation(postId, null, location.parentPageCursor)
      if (!owns()) return
      await this.loadLocation(postId, location.parentId, location.pageCursor)
    } else await this.loadLocation(postId, null, location.pageCursor)
    if (!owns()) return
    this.firstReadFailed(postId, {
      begunAt,
      // A thread viewed before keeps its pages, so only the comment itself shows that the
      // notification was answered.
      missing: () => {
        const state = this.current(postId)
        return location.commentId
          ? !this.publicIds(state).has(location.commentId)
          : !(location.parentId ? state.replies.has(location.parentId) : state.roots)
      },
      again: () => this.loadTarget(postId, location),
    })
  }

  async loadLocation(
    postId: string,
    parent: string | null,
    cursor: string | null
  ): Promise<void> {
    const state = this.current(postId)
    const key = `${postId}/${parent ?? ''}`
    const owns = this.ownRequest(postId, key)
    try {
      const page = parent
        ? await this.transport.replies(postId, parent, cursor ?? undefined)
        : await this.transport.roots(postId, cursor ?? undefined)
      if (!owns()) return
      this.startCursors.set(key, cursor ?? undefined)
      this.publicPages.set(key, 1)
      if (parent) state.replies.set(parent, page)
      else state.roots = page
    } catch (error) {
      if (owns()) this.failed(postId, state, error)
    } finally {
      if (owns()) this.emit()
    }
  }

  statuses(
    postId: string,
    append = false,
    required = false,
    signal?: AbortSignal
  ): Promise<void> {
    const pending = this.statusesPending.get(postId)
    if (pending) {
      const joined = append
        ? pending.then(() => this.statuses(postId, true, required, signal))
        : pending
      return required ? joined : joined.catch(() => undefined)
    }
    const operation = this.readStatuses(postId, append, signal)
    this.statusesPending.set(postId, operation)
    const finished = operation.finally(() => {
      if (this.statusesPending.get(postId) === operation)
        this.statusesPending.delete(postId)
    })
    return required ? finished : finished.catch(() => undefined)
  }

  private async readStatuses(
    postId: string,
    append: boolean,
    signal?: AbortSignal
  ): Promise<void> {
    const state = this.current(postId)
    if (append && !state.submissionsCursor) return
    const isCurrent = this.ownRequest(postId, `${postId}/private`)
    const targetPages = append
      ? 1
      : Math.max(
          this.privatePageCount(postId),
          Math.ceil(state.submissions.length / COMMUNITY_COMMENT_PAGE_SIZE)
        )
    const collected: CommunityCommentSubmission[] = []
    let cursor = append ? (state.submissionsCursor ?? undefined) : undefined
    let pages = 0
    try {
      do {
        const page = await (signal
          ? this.transport.submissions(postId, cursor, signal)
          : this.transport.submissions(postId, cursor))
        if (signal?.aborted) throw new CommunityRequestSuperseded()
        if (!isCurrent()) return
        collected.push(...page.items)
        cursor = page.nextCursor ?? undefined
        pages++
      } while (cursor && pages < targetPages)
      this.acceptStatuses(postId, state, collected, append, cursor, pages)
    } catch (error) {
      if (isCurrent()) {
        this.failed(postId, state, error)
        this.emit()
        throw error
      }
    }
  }

  private acceptStatuses(
    postId: string,
    state: CommentThreadState,
    collected: CommunityCommentSubmission[],
    append: boolean,
    cursor: string | undefined,
    pages: number
  ): void {
    const previous = new Map(state.submissions.map((item) => [item.id, item.status]))
    // A comment a live insert already shows publicly needs no "refresh to view" prompt;
    // that wording is only for the polling fallback, where it is not yet in the thread.
    const publicIds = this.publicIds(state)
    // Invalidating drops the answer of every public read in flight, so those reads are
    // issued again once the suppression is in place; otherwise the thread stays empty.
    const discarded = [...this.pendingLoads.values()].filter(
      (pending) => pending.postId === postId
    )
    let invalidated = false
    for (const item of collected) {
      if (['author_deleted', 'consent_suspended', 'erased'].includes(item.status)) {
        // Only a status that is new to the client drops reads in flight, so the same
        // status arriving on every poll cannot keep discarding the reads issued again.
        if (previous.get(item.id) !== item.status) {
          this.invalidateReads(postId, false)
          invalidated = true
        }
        this.suppress(state, item.id)
      }
      if (
        previous.get(item.id) === 'pending_screening' &&
        item.status !== 'pending_screening' &&
        !(item.status === 'published' && publicIds.has(item.id))
      )
        this.announce(state, `community.comments.status.${item.status}`)
    }
    this.reconcileSubmissions(state, collected, append)
    state.error = null
    state.submissionsCursor = cursor ?? null
    this.statusPages.set(postId, append ? this.privatePageCount(postId) + pages : pages)
    this.emit()
    if (invalidated) {
      for (const { parentId, append: more } of discarded)
        void this.load(postId, parentId, more)
    }
  }

  private isDefinitiveRejection(error: unknown): boolean {
    const status =
      error && typeof error === 'object' && 'httpStatus' in error
        ? error.httpStatus
        : undefined
    return (
      [400, 403, 409, 429].includes(status as number) ||
      ['age_gate', 'disabled', 'rate_limited', 'reason_changed', 'self_report'].includes(
        this.failureReason(error)
      )
    )
  }

  async submit(postId: string, locale: SupportedLocale): Promise<void> {
    const state = this.current(postId)
    if (state.pending) return
    // A transport-uncertain submission retains the exact UUID and payload until reconciled.
    let input = state.unresolved
    if (!input) {
      const parsed = createCommunityCommentInputSchema.safeParse({
        ...state.draft,
        mutationId: this.newId(),
        locale,
      })
      if (!parsed.success) {
        state.error = 'community.comments.invalid'
        this.emit()
        return
      }
      input = parsed.data
      state.unresolved = input
    }
    const valid = this.ticket(postId)
    state.pending = true
    state.error = null
    this.emit()
    try {
      const result = await this.transport.create(postId, input)
      if (!valid()) return
      const privateKey = `${postId}/private`
      this.requests.set(privateKey, (this.requests.get(privateKey) ?? 0) + 1)
      this.statusesPending.delete(postId)
      this.reconcileSubmissions(
        state,
        [result, ...state.submissions.filter((item) => item.id !== result.id)],
        false
      )
      state.unresolved = null
      if (
        state.draft.body.normalize('NFC').trim() === input.body &&
        state.draft.parentId === input.parentId
      )
        state.draft = { body: '', parentId: null }
      this.announce(state, 'community.comments.submitted')
    } catch (error) {
      if (valid()) {
        if (this.isDefinitiveRejection(error)) state.unresolved = null
        this.failed(postId, state, error)
      }
    } finally {
      if (valid()) {
        state.pending = false
        this.emit()
      }
    }
  }

  async delete(postId: string, commentId: string): Promise<void> {
    const state = this.current(postId),
      valid = this.ticket(postId)
    try {
      const deleted = await this.transport.delete(postId, commentId)
      if (!valid()) return
      this.invalidateReads(postId)
      this.suppress(state, commentId)
      state.error = null
      state.submissions = state.submissions.map((item) =>
        item.id === commentId ? deleted : item
      )
      this.announce(state, 'community.comments.deleted')
      this.emit()
    } catch (error) {
      if (valid()) {
        this.failed(postId, state, error)
        this.emit()
      }
    }
  }

  async report(
    postId: string,
    commentId: string,
    reason: CommunityReportReason
  ): Promise<boolean> {
    const state = this.current(postId),
      valid = this.ticket(postId)
    try {
      await this.transport.report(postId, commentId, reason)
      if (valid()) {
        state.error = null
        this.announce(state, 'community.comments.reported')
        this.emit()
        return true
      }
    } catch (error) {
      if (valid()) {
        this.failed(postId, state, error)
        this.emit()
      }
    }
    return false
  }
}

/** A local cache scope only. Authentication remains owned by each platform. */
export function commentSessionIdentity(token: string | null | undefined): string | null {
  if (!token) return null
  try {
    const encoded = token.split('.')[1]
    if (!encoded) return token
    const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/')
    const claims: unknown = JSON.parse(
      atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='))
    )
    if (
      claims &&
      typeof claims === 'object' &&
      'sub' in claims &&
      typeof claims.sub === 'string'
    )
      return claims.sub
  } catch {
    /* Synthetic opaque tokens still receive an isolated cache scope. */
  }
  return token
}
