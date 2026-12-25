// Learning path Step 128: Review and save imported pieces.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-128-review-and-save-imported-pieces
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ClosetImportCapture,
  createClosetImportClient,
} from '../src/closet-import-capture'
import {
  closetImportConfirmInputSchema,
  closetImportConfirmResponseSchema,
  closetImportReviewResponseSchema,
  type ClosetImportResult,
  type ClosetImportReview,
} from '../src/contracts/http'

const member = { account: 'synthetic-import-owner', epoch: 1 }
const baseUrl = 'https://api.example.test'
const fixedTime = '2026-12-24T14:00:00.000Z'
const lifetime = 15 * 60_000
const image = 'UklGRh4AAABXRUJQVlA4TBEAAAAvA8AAAAfQn7JWqv+BiOh/AAA='
const photo = '/9j/4AAQSkZJRgABAQAAAQABAAD/'

const garment = (id: string) => ({
  id,
  status: 'ready' as const,
  category: 'top' as const,
  material: null,
  comfortRange: null,
  tagsConfirmedAt: fixedTime,
  fileSizeBytes: 42,
  mimeType: 'image/webp' as const,
  retentionStatus: 'active' as const,
  createdAt: fixedTime,
  committedAt: fixedTime,
  imageAccess: null,
})

const candidate = (id: string, token: string) => ({
  id,
  token,
  label: `Synthetic ${token}`,
  brand: null,
  colorFamily: null,
  tags: { category: 'top' as const },
  preview: image,
  possibleMatches: [],
})

const shirt = candidate('a5e5d098-ca6a-4222-a01e-171824992f38', 'shirt-token')
const jeans = candidate('aa72d0a9-bad6-47a4-aa99-5be296e3e0f2', 'jeans-token')
const owned = {
  ...candidate('08c5bf9a-ad71-4cce-ae9e-2fb79db59051', 'owned-token'),
  possibleMatches: [garment('11ac09ab-0011-4d1a-bc3a-9595f07781cb')],
}
const scarf = {
  ...candidate('98bb78fe-58b3-447b-83d4-84507fbab462', 'scarf-token'),
  preview: null,
}

const draft = (
  candidates: ClosetImportReview['candidates'],
  expiresAt = new Date(Date.now() + lifetime).toISOString()
) =>
  Response.json(
    closetImportReviewResponseSchema.parse({
      draftId: '5b1f3f1c-6d58-4a7e-9a3c-0c8f1c8e2b11',
      sourceKind: 'receipt',
      expiresAt,
      candidates,
    })
  )

const savedRow = (id: string): ClosetImportResult => ({
  id,
  status: 'saved',
  garment: garment(id),
})
const failedRow = (
  id: string,
  code: Extract<ClosetImportResult, { status: 'failed' }>['code']
): ClosetImportResult => ({ id, status: 'failed', code })
const answer = (...results: ClosetImportResult[]) =>
  Response.json(closetImportConfirmResponseSchema.parse({ results }))

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function harness() {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(fixedTime))
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()
  vi.stubGlobal('fetch', fetch)
  const bearer = vi.fn<() => string | null>(() => 'synthetic-bearer')
  const isCurrent = vi.fn(() => true)
  const onCommitted = vi.fn()
  const onComplete = vi.fn()
  const notify = vi.fn()
  const client = createClosetImportClient(() => baseUrl, bearer)
  const capture = new ClosetImportCapture(
    { ...client, isCurrent, onCommitted, onComplete },
    notify
  )
  const open = async (...candidates: ClosetImportReview['candidates']) => {
    fetch.mockResolvedValueOnce(draft(candidates))
    await capture.open(member, 'fixture')
  }
  /** The items of the nth request, counted from 0 with the review first. */
  const sent = (call: number) => {
    const body = fetch.mock.calls[call]?.[1].body
    if (typeof body !== 'string') throw new Error('Expected a JSON confirmation body')
    return closetImportConfirmInputSchema.parse(JSON.parse(body)).items
  }
  return {
    capture,
    client,
    open,
    sent,
    fetch,
    bearer,
    isCurrent,
    onCommitted,
    onComplete,
    notify,
  }
}

const closed = { phase: 'closed', rows: [] }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('CC-9.2 shared closet import review', () => {
  it('[P0] [9.2-FLAG] lists the open sources with a private read', async () => {
    const { client, fetch } = harness()
    fetch.mockResolvedValueOnce(Response.json({ sources: [] }))

    const ticket = { session: member, abort: new AbortController() }
    expect(await client.sources(ticket)).toEqual([])

    const [url, request] = fetch.mock.calls[0]!
    expect(url).toBe(`${baseUrl}/api/v1/wardrobe/imports/sources`)
    expect(request).toMatchObject({
      method: 'GET',
      headers: { Authorization: 'Bearer synthetic-bearer' },
    })
    expect(request.body).toBeUndefined()
  })

  it('[P0] [9.2-REVIEW] sends only the kept pieces with their edited tags', async () => {
    const { capture, open, fetch, sent, onCommitted, onComplete } = harness()
    await open(shirt, jeans)
    expect(fetch.mock.calls[0]![0]).toBe(`${baseUrl}/api/v1/wardrobe/imports/review`)
    expect(JSON.parse(fetch.mock.calls[0]![1].body as string)).toEqual({
      sourceId: 'fixture',
    })
    expect(capture.state).toMatchObject({
      phase: 'review',
      sourceKind: 'receipt',
      rows: [
        { id: shirt.id, position: 0, selected: true, status: 'editing' },
        { id: jeans.id, position: 1, selected: true, status: 'editing' },
      ],
    })

    capture.remove(shirt.id)
    capture.setTags(jeans.id, { category: 'bottom', material: 'denim' })
    expect(capture.state.rows).toMatchObject([{ id: jeans.id, position: 1 }])
    fetch.mockResolvedValueOnce(answer(savedRow(jeans.id)))
    await capture.save()

    expect(fetch.mock.calls[1]![0]).toBe(`${baseUrl}/api/v1/wardrobe/imports/confirm`)
    expect(sent(1)).toEqual([
      {
        id: jeans.id,
        token: jeans.token,
        tags: { category: 'bottom', material: 'denim' },
      },
    ])
    expect(onCommitted).toHaveBeenCalledExactlyOnceWith(
      garment(jeans.id),
      'synthetic-bearer'
    )
    expect(onComplete).toHaveBeenCalledOnce()
    expect(capture.state).toEqual(closed)
  })

  it('[P1] [9.2-MATCH] leaves a possible match unselected and saves it when the member picks it', async () => {
    const { capture, open, fetch, sent } = harness()
    await open(owned)
    expect(capture.state.rows).toMatchObject([
      { selected: false, possibleMatches: owned.possibleMatches },
    ])
    await capture.save()
    expect(fetch).toHaveBeenCalledOnce()

    capture.setSelected(owned.id, true)
    fetch.mockResolvedValueOnce(answer(savedRow(owned.id)))
    await capture.save()
    expect(sent(1).map(({ id }) => id)).toEqual([owned.id])
  })

  it('[P1] [9.2-NOIMG] keeps a piece without an image and sends it only with a photo', async () => {
    const { capture, open, fetch, sent } = harness()
    await open(scarf)
    capture.setSelected(scarf.id, true)
    expect(capture.state.rows).toMatchObject([{ id: scarf.id, selected: false }])
    await capture.save()
    expect(fetch).toHaveBeenCalledOnce()

    capture.setPhoto(scarf.id, photo)
    expect(capture.state.rows).toMatchObject([{ selected: true, photo }])
    fetch.mockResolvedValueOnce(answer(savedRow(scarf.id)))
    await capture.save()
    expect(sent(1)).toMatchObject([{ id: scarf.id, photo }])
  })

  it('[P1] [9.2-NOIMG] ignores a photo for a piece the source already pictures', async () => {
    const { capture, open } = harness()
    await open(shirt)
    expect(capture.acceptsPhoto(shirt.id)).toBe(false)
    capture.setPhoto(shirt.id, photo)
    expect(capture.state.rows).toMatchObject([{ photo: null }])
  })

  it('[P1] [9.2-NOIMG] reopens a refused photo and sends the replacement', async () => {
    const { capture, open, fetch, sent } = harness()
    await open(scarf)
    capture.setPhoto(scarf.id, photo)
    fetch.mockResolvedValueOnce(answer(failedRow(scarf.id, 'IMPORT_PHOTO_INVALID')))
    await capture.save()
    expect(capture.state).toMatchObject({
      phase: 'retry',
      rows: [
        {
          status: 'editing',
          photo: null,
          selected: false,
          failure: 'IMPORT_PHOTO_INVALID',
        },
      ],
    })

    const replacement = 'iVBORw0KGgoAAAANSUhEUgAA'
    capture.setPhoto(scarf.id, replacement)
    fetch.mockResolvedValueOnce(answer(savedRow(scarf.id)))
    await capture.save()
    expect(sent(2)).toMatchObject([{ id: scarf.id, photo: replacement }])
  })

  it('[P0] [9.2-NOIMG] holds the save until a picked photo is ready', async () => {
    const { capture, open, fetch, sent } = harness()
    await open(shirt, scarf)
    const reading = deferred<string>()
    const adding = capture.addPhoto(scarf.id, () => reading.promise)
    expect(capture.isPreparing).toBe(true)
    expect(capture.state.rows).toMatchObject([{}, { preparing: true, selected: false }])
    await capture.save()
    expect(fetch).toHaveBeenCalledOnce()

    reading.resolve(photo)
    await adding
    expect(capture.isPreparing).toBe(false)
    expect(capture.state.rows).toMatchObject([{}, { preparing: false, selected: true }])
    fetch.mockResolvedValueOnce(answer(savedRow(shirt.id), savedRow(scarf.id)))
    await capture.save()
    expect(sent(1)).toMatchObject([{ id: shirt.id }, { id: scarf.id, photo }])
  })

  it.each(['resolves', 'fails'] as const)(
    '[P0] [9.2-NOIMG] keeps the latest pick when an older one %s late',
    async (ending) => {
      const { capture, open } = harness()
      await open(scarf)
      let endOlder!: () => void
      const older = new Promise<string>((resolve, reject) => {
        endOlder = () =>
          ending === 'resolves' ? resolve(image) : reject(new Error('Unreadable'))
      })
      const newer = deferred<string>()
      const first = capture.addPhoto(scarf.id, () => older)
      const second = capture.addPhoto(scarf.id, () => newer.promise)
      endOlder()
      await first
      expect(capture.state.rows).toMatchObject([{ photo: null, preparing: true }])
      expect(capture.state.rows[0]?.failure).toBeUndefined()

      newer.resolve(photo)
      await second
      expect(capture.state.rows).toMatchObject([
        { photo, preparing: false, selected: true },
      ])
    }
  )

  it('[P1] [9.2-NOIMG] explains an unreadable photo and takes another', async () => {
    const { capture, open } = harness()
    await open(scarf)
    await capture.addPhoto(scarf.id, () => Promise.reject(new Error('Unreadable')))
    expect(capture.state.rows).toMatchObject([
      { photo: null, preparing: false, selected: false, failure: 'IMPORT_PHOTO_INVALID' },
    ])
    expect(capture.isPreparing).toBe(false)
    await capture.addPhoto(scarf.id, () => Promise.resolve(photo))
    expect(capture.state.rows).toMatchObject([{ photo, selected: true }])
    expect(capture.state.rows[0]?.failure).toBeUndefined()
  })

  it('[P0] [9.2-RACE] drops a photo that is ready after the draft closed', async () => {
    const { capture, open, notify } = harness()
    await open(scarf)
    const reading = deferred<string>()
    const adding = capture.addPhoto(scarf.id, () => reading.promise)
    capture.reset()
    notify.mockClear()
    reading.resolve(photo)
    await adding
    expect(capture.state).toEqual(closed)
    expect(notify).not.toHaveBeenCalled()
  })

  it('[P0] [9.2-RETRY] keeps the saved row and retries only the failed one with the same key', async () => {
    const { capture, open, fetch, sent, onCommitted, onComplete } = harness()
    await open(shirt, jeans)
    fetch.mockResolvedValueOnce(
      answer(savedRow(shirt.id), failedRow(jeans.id, 'IMPORT_SAVE_FAILED'))
    )
    await capture.save()
    expect(capture.state).toMatchObject({
      phase: 'retry',
      error: 'saveFailed',
      rows: [
        { id: shirt.id, status: 'saved' },
        { id: jeans.id, status: 'failed', failure: 'IMPORT_SAVE_FAILED' },
      ],
    })
    expect(onCommitted).toHaveBeenCalledExactlyOnceWith(
      garment(shirt.id),
      'synthetic-bearer'
    )
    expect(onComplete).not.toHaveBeenCalled()

    fetch.mockResolvedValueOnce(answer(savedRow(jeans.id)))
    await capture.save()
    expect(sent(2)).toEqual([sent(1)[1]])
    expect(onCommitted.mock.calls.map(([saved]) => (saved as { id: string }).id)).toEqual(
      [shirt.id, jeans.id]
    )
    expect(onComplete).toHaveBeenCalledOnce()
    expect(capture.state).toEqual(closed)
  })

  it('[P0] [9.2-RETRY] asks again about a row that is still being saved', async () => {
    const { capture, open, fetch, sent, onComplete } = harness()
    await open(shirt)
    fetch.mockResolvedValueOnce(answer({ id: shirt.id, status: 'in_progress' }))
    await capture.save()
    expect(capture.state).toMatchObject({
      phase: 'retry',
      rows: [{ status: 'unresolved' }],
    })
    expect(onComplete).not.toHaveBeenCalled()

    fetch.mockResolvedValueOnce(answer(savedRow(shirt.id)))
    await capture.save()
    expect(sent(2)).toEqual(sent(1))
    expect(onComplete).toHaveBeenCalledOnce()
  })

  it.each(['IMPORT_KEY_REUSED', 'IMPORT_UNAVAILABLE'] as const)(
    '[P0] [9.2-RETRY] never resends a row refused with %s',
    async (code) => {
      const { capture, open, fetch } = harness()
      await open(shirt)
      fetch.mockResolvedValueOnce(answer(failedRow(shirt.id, code)))
      await capture.save()
      expect(capture.state.rows).toMatchObject([{ status: 'failed', failure: code }])
      expect(capture.pendingCount).toBe(0)

      await capture.save()
      expect(fetch).toHaveBeenCalledTimes(2)
    }
  )

  it.each([
    { name: 'a lost response', fail: () => Promise.reject(new TypeError('offline')) },
    {
      name: 'a server error',
      fail: () => Promise.resolve(Response.json({}, { status: 500 })),
    },
    {
      name: 'a gateway timeout',
      fail: () => Promise.resolve(new Response('timeout', { status: 504 })),
    },
  ])(
    '[P0] [9.2-LOST] locks the row and repeats the same body after $name',
    async ({ fail }) => {
      const { capture, open, fetch, onCommitted } = harness()
      await open(shirt)
      fetch.mockImplementationOnce(fail)
      await capture.save()
      expect(capture.state).toMatchObject({
        phase: 'retry',
        error: 'saveFailed',
        rows: [{ status: 'unresolved' }],
      })
      expect(onCommitted).not.toHaveBeenCalled()

      capture.setTags(shirt.id, { category: 'outerwear' })
      capture.setSelected(shirt.id, false)
      capture.remove(shirt.id)
      fetch.mockResolvedValueOnce(answer(savedRow(shirt.id)))
      await capture.save()

      expect(fetch.mock.calls[2]![1].body).toBe(fetch.mock.calls[1]![1].body)
      expect(onCommitted).toHaveBeenCalledOnce()
    }
  )

  it.each([
    { status: 400, code: 'IMPORT_INVALID', error: 'expired' },
    { status: 403, code: 'GUARDIAN_CONSENT_REQUIRED', error: 'consentRequired' },
    {
      status: 403,
      code: 'Guardian consent required before continuing',
      error: 'consentRequired',
    },
    { status: 401, code: 'UNAUTHORIZED', error: 'signedOut' },
    { status: 503, code: 'IMPORT_DISABLED', error: 'unavailable' },
  ])(
    '[P0] [9.2-REVOKE] clears the draft when a save answers $code',
    async ({ status, code, error }) => {
      const { capture, open, fetch, onCommitted } = harness()
      await open(shirt)
      fetch.mockResolvedValueOnce(Response.json({ code }, { status }))
      await capture.save()
      await capture.save()

      expect(capture.state).toEqual({ ...closed, error })
      expect(fetch).toHaveBeenCalledTimes(2)
      expect(onCommitted).not.toHaveBeenCalled()
    }
  )

  it.each([
    { status: 403, code: 'GUARDIAN_CONSENT_REQUIRED', error: 'consentRequired' },
    { status: 503, code: 'IMPORT_DISABLED', error: 'unavailable' },
    { status: 500, code: 'INTERNAL', error: 'unavailable' },
  ])(
    '[P0] [9.2-REVOKE] shows no pieces when a review answers $code',
    async ({ status, code, error }) => {
      const { capture, fetch } = harness()
      fetch.mockResolvedValueOnce(Response.json({ code }, { status }))
      await capture.open(member, 'fixture')
      expect(capture.state).toEqual({ ...closed, error })
    }
  )

  it.each(['cancel', 'account switch'] as const)(
    '[P0] [9.2-RACE] drops a review that answers after %s',
    async (leave) => {
      const { capture, fetch, notify, isCurrent } = harness()
      const response = deferred<Response>()
      fetch.mockReturnValueOnce(response.promise)
      const opening = capture.open(member, 'fixture')
      await vi.advanceTimersByTimeAsync(0)
      expect(capture.state.phase).toBe('loading')
      const signal = fetch.mock.calls[0]![1].signal!

      if (leave === 'cancel') capture.reset()
      else isCurrent.mockReturnValue(false)
      notify.mockClear()
      response.resolve(draft([shirt]))
      await opening

      expect(capture.state.rows).toEqual([])
      expect(notify).not.toHaveBeenCalled()
      if (leave === 'cancel') expect(signal.aborted).toBe(true)
    }
  )

  it.each(['cancel', 'account switch'] as const)(
    '[P0] [9.2-RACE] adds nothing when a save answers after %s',
    async (leave) => {
      const { capture, open, fetch, notify, isCurrent, onCommitted, onComplete } =
        harness()
      await open(shirt)
      const response = deferred<Response>()
      fetch.mockReturnValueOnce(response.promise)
      const saving = capture.save()
      await vi.advanceTimersByTimeAsync(0)
      expect(fetch).toHaveBeenCalledTimes(2)
      const signal = fetch.mock.calls[1]![1].signal!

      if (leave === 'cancel') capture.reset()
      else isCurrent.mockReturnValue(false)
      notify.mockClear()
      response.resolve(answer(savedRow(shirt.id)))
      await saving

      expect(onCommitted).not.toHaveBeenCalled()
      expect(onComplete).not.toHaveBeenCalled()
      expect(notify).not.toHaveBeenCalled()
      if (leave === 'cancel') expect(signal.aborted).toBe(true)
    }
  )

  it('[P0] [9.2-RACE] keeps the newer review when the older one fails late', async () => {
    const { capture, fetch, open } = harness()
    const older = deferred<Response>()
    fetch.mockReturnValueOnce(older.promise)
    const opening = capture.open(member, 'fixture')
    await vi.advanceTimersByTimeAsync(0)
    await open(jeans)
    older.resolve(Response.json({ code: 'IMPORT_INVALID' }, { status: 400 }))
    await opening

    expect(capture.state).toMatchObject({ phase: 'review', rows: [{ id: jeans.id }] })
    expect(capture.state.error).toBeUndefined()
  })

  it('[P0] [9.2-RACE] sends one request when save is pressed twice', async () => {
    const { capture, open, fetch } = harness()
    await open(shirt)
    const response = deferred<Response>()
    fetch.mockReturnValueOnce(response.promise)
    const saving = capture.save()
    await capture.save()
    response.resolve(answer(savedRow(shirt.id)))
    await saving
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('[P0] [9.2-EXPIRE] clears previews at 15 minutes even when the server allows longer', async () => {
    const { capture, fetch } = harness()
    const longer = new Date(Date.now() + lifetime * 2).toISOString()
    fetch.mockResolvedValueOnce(draft([shirt], longer))
    await capture.open(member, 'fixture')
    await vi.advanceTimersByTimeAsync(lifetime - 1)
    expect(capture.state.rows).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(capture.state).toEqual({ ...closed, error: 'expired' })
  })

  it.each(['remove', 'setTags', 'setSelected', 'save'] as const)(
    '[P0] [9.2-EXPIRE] refuses %s at the deadline before the timer fires',
    async (action) => {
      const { capture, open, fetch } = harness()
      await open(shirt)
      vi.setSystemTime(new Date(Date.parse(fixedTime) + lifetime))
      await {
        remove: () => capture.remove(shirt.id),
        setTags: () => capture.setTags(shirt.id, { category: 'outerwear' }),
        setSelected: () => capture.setSelected(shirt.id, false),
        save: () => capture.save(),
      }[action]()
      expect(capture.state).toEqual({ ...closed, error: 'expired' })
      expect(fetch).toHaveBeenCalledOnce()
    }
  )

  it('[P0] [9.2-EXPIRE] still reports a save that was under way at the deadline', async () => {
    const { capture, open, fetch, onCommitted, onComplete } = harness()
    await open(shirt)
    await vi.advanceTimersByTimeAsync(lifetime - 1000)
    const response = deferred<Response>()
    fetch.mockReturnValueOnce(response.promise)
    const saving = capture.save()
    await vi.advanceTimersByTimeAsync(1000)
    expect(capture.state).toMatchObject({ phase: 'saving', rows: [] })

    response.resolve(answer(savedRow(shirt.id)))
    await saving
    expect(onCommitted).toHaveBeenCalledOnce()
    expect(onComplete).toHaveBeenCalledOnce()
    expect(capture.state).toEqual(closed)
  })

  it.each([
    {
      name: 'fails the other piece',
      rest: [failedRow(jeans.id, 'IMPORT_SAVE_FAILED')],
    },
    { name: 'leaves the other piece out', rest: [] },
  ])(
    '[P0] [9.2-EXPIRE] keeps the saved piece when a late answer $name',
    async ({ rest }) => {
      const { capture, open, fetch, onCommitted, onComplete } = harness()
      await open(shirt, jeans)
      await vi.advanceTimersByTimeAsync(lifetime - 1000)
      const response = deferred<Response>()
      fetch.mockReturnValueOnce(response.promise)
      const saving = capture.save()
      await vi.advanceTimersByTimeAsync(1000)

      response.resolve(answer(savedRow(shirt.id), ...rest))
      await saving
      expect(onCommitted).toHaveBeenCalledExactlyOnceWith(
        garment(shirt.id),
        'synthetic-bearer'
      )
      expect(onComplete).not.toHaveBeenCalled()
      expect(capture.state).toEqual({ ...closed, error: 'expired' })
    }
  )

  it('[P0] [9.2-REVOKE] keeps the saved piece and drops the draft when consent ends between rows', async () => {
    const { capture, open, fetch, onCommitted, onComplete } = harness()
    await open(shirt, jeans)
    fetch.mockResolvedValueOnce(
      answer(savedRow(shirt.id), failedRow(jeans.id, 'IMPORT_DRAFT_ENDED'))
    )
    await capture.save()
    expect(onCommitted).toHaveBeenCalledExactlyOnceWith(
      garment(shirt.id),
      'synthetic-bearer'
    )
    expect(onComplete).not.toHaveBeenCalled()
    expect(capture.state).toEqual({ ...closed, error: 'expired' })

    await capture.save()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('[P0] [9.2-EXPIRE] reports the expiry when a save fails after the deadline', async () => {
    const { capture, open, fetch, onCommitted } = harness()
    await open(shirt)
    await vi.advanceTimersByTimeAsync(lifetime - 1000)
    const response = deferred<Response>()
    fetch.mockReturnValueOnce(response.promise)
    const saving = capture.save()
    await vi.advanceTimersByTimeAsync(1000)

    response.resolve(Response.json({}, { status: 500 }))
    await saving
    expect(capture.state).toEqual({ ...closed, error: 'expired' })
    expect(onCommitted).not.toHaveBeenCalled()
  })

  it('[P0] [9.2-EXPIRE] shows no pieces from a draft that arrives expired', async () => {
    const { capture, fetch, notify } = harness()
    fetch.mockResolvedValueOnce(draft([shirt], fixedTime))
    await capture.open(member, 'fixture')
    expect(capture.state).toEqual({ ...closed, error: 'expired' })
    expect(notify).not.toHaveBeenCalledWith(expect.objectContaining({ phase: 'review' }))
  })

  it('[P0] [9.2-REVIEW] asks to try again when the review request never gets an answer', async () => {
    const { capture, fetch } = harness()
    fetch.mockRejectedValueOnce(new TypeError('offline'))
    await capture.open(member, 'fixture')
    expect(capture.state).toEqual({ ...closed, error: 'unavailable' })
  })

  it('[P0] [9.2-RACE] discards the draft without a notice when its screen is gone', async () => {
    const { capture, open, notify } = harness()
    await open(shirt)
    notify.mockClear()
    capture.reset(false)
    expect(capture.state).toEqual(closed)
    expect(notify).not.toHaveBeenCalled()
  })

  it('[P0] [9.2-RACE] ignores an edit while a save is under way', async () => {
    const { capture, open, fetch, notify } = harness()
    await open(shirt, owned)
    const response = deferred<Response>()
    fetch.mockReturnValueOnce(response.promise)
    const saving = capture.save()
    const during = capture.state
    expect(during).toMatchObject({
      phase: 'saving',
      rows: [{ status: 'sending' }, { status: 'editing' }],
    })
    notify.mockClear()
    capture.setSelected(owned.id, true)
    capture.remove(owned.id)
    expect(capture.state).toBe(during)
    expect(notify).not.toHaveBeenCalled()

    response.resolve(answer(savedRow(shirt.id)))
    await saving
    expect(capture.state).toEqual(closed)
  })

  it('[P0] [9.2-RACE] stays closed when a save fails after cancel', async () => {
    const { capture, open, fetch, notify } = harness()
    await open(shirt)
    const response = deferred<Response>()
    fetch.mockReturnValueOnce(response.promise)
    const saving = capture.save()
    capture.reset()
    notify.mockClear()
    response.resolve(Response.json({}, { status: 500 }))
    await saving
    expect(capture.state).toEqual(closed)
    expect(notify).not.toHaveBeenCalled()
  })

  it('[P1] [9.2-NOIMG] leaves a pictured piece alone when a photo is refused', async () => {
    const { capture, open } = harness()
    await open(shirt)
    const [before] = capture.state.rows
    capture.rejectPhoto(shirt.id)
    expect(capture.state.rows).toEqual([before])
  })

  it('[P1] [9.2-NOIMG] never reads a photo for a removed piece', async () => {
    const { capture, open } = harness()
    await open(shirt, scarf)
    capture.remove(scarf.id)
    const read = vi.fn(() => Promise.resolve(photo))
    await capture.addPhoto(scarf.id, read)
    expect(read).not.toHaveBeenCalled()
    expect(capture.state.rows).toHaveLength(1)
  })

  it('[P0] [9.2-LOST] leaves an unsent piece open after a lost answer', async () => {
    const { capture, open, fetch, sent } = harness()
    await open(shirt, owned)
    fetch.mockRejectedValueOnce(new TypeError('offline'))
    await capture.save()
    expect(capture.state).toMatchObject({
      phase: 'retry',
      rows: [{ status: 'unresolved' }, { status: 'editing', selected: false }],
    })

    fetch.mockResolvedValueOnce(answer(savedRow(shirt.id)))
    await capture.save()
    expect(sent(2).map(({ id }) => id)).toEqual([shirt.id])
  })

  it('[P0] [9.2-RETRY] asks again about a sent piece the answer leaves out', async () => {
    const { capture, open, fetch, sent, onComplete } = harness()
    await open(shirt, jeans)
    fetch.mockResolvedValueOnce(answer(savedRow(shirt.id)))
    await capture.save()
    expect(capture.state).toMatchObject({
      phase: 'retry',
      rows: [{ status: 'saved' }, { id: jeans.id, status: 'unresolved' }],
    })
    expect(onComplete).not.toHaveBeenCalled()

    fetch.mockResolvedValueOnce(answer(savedRow(jeans.id)))
    await capture.save()
    expect(sent(2)).toEqual([sent(1)[1]])
    expect(onComplete).toHaveBeenCalledOnce()
  })
})
