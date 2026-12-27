// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createApiClient,
  onMemberDenial,
  parsePendingDeletions,
  readAccountDeletionStatus,
  settlePendingDeletion,
  storageKeyNames,
  submitAccountDeletion,
} from '../src'

const REFERENCE = '3f0b5a54-7a53-4e6e-9f43-0d3b4a1c9b11'
const STATUS = {
  state: 'in_progress',
  requestedAt: '2026-12-26T12:00:00.000Z',
  completeBy: '2027-01-02T12:00:00.000Z',
  completedAt: null,
}
const refused = (status: number, body: unknown = {}) =>
  Object.assign(new Error('refused'), { response: Response.json(body, { status }) })

function api(over: { post?: unknown; status?: unknown }) {
  const answer = (value: unknown) =>
    vi.fn(() => (value instanceof Error ? Promise.reject(value) : Promise.resolve(value)))
  return {
    apiV1AccountDeletionGet: vi.fn(),
    apiV1AccountDeletionPost: answer(over.post),
    apiV1AccountDeletionStatusPost: answer(over.status ?? refused(404)),
  } as never as Parameters<typeof submitAccountDeletion>[0]
}

describe('submitAccountDeletion (Story 8.17)', () => {
  it('[8.17-CLIENT-01] returns the receipt', async () => {
    const receipt = { reference: REFERENCE, ...STATUS }
    await expect(
      submitAccountDeletion(api({ post: receipt }), REFERENCE)
    ).resolves.toEqual({
      kind: 'accepted',
      receipt,
    })
  })

  it.each([
    ['the connection dropped', new Error('network')],
    ['the identity was already deleted', refused(401)],
    ['the server failed after the commit', refused(500)],
  ])('[8.17-CLIENT-02] finds an accepted request when %s', async (_label, post) => {
    await expect(
      submitAccountDeletion(api({ post, status: STATUS }), REFERENCE)
    ).resolves.toEqual({ kind: 'accepted', receipt: { reference: REFERENCE, ...STATUS } })
  })

  it.each([
    ['a request that never arrived', new Error('network'), refused(404), 'unavailable'],
    ['an unreadable status', refused(500), refused(503), 'unavailable'],
    [
      'a stale code',
      refused(403, { code: 'deletion_code_required' }),
      STATUS,
      'code_required',
    ],
    ['another refusal', refused(403, { code: 'denied' }), refused(404), 'unavailable'],
    ['a used reference', refused(409), STATUS, 'reference_taken'],
  ])(
    '[8.17-CLIENT-03] never reports %s as deleted',
    async (_label, post, status, kind) => {
      await expect(
        submitAccountDeletion(api({ post, status }), REFERENCE)
      ).resolves.toEqual({
        kind,
      })
    }
  )
})

describe('readAccountDeletionStatus (Story 8.17)', () => {
  it.each([
    [404, 'unknown'],
    [400, 'unknown'],
    [429, 'unavailable'],
    [500, 'unavailable'],
  ])('[8.17-CLIENT-04] reads %s as %s', async (status, kind) => {
    await expect(
      readAccountDeletionStatus(api({ status: refused(status) }), REFERENCE)
    ).resolves.toEqual({ kind })
  })
})

describe('settlePendingDeletion (Story 8.17 AC14)', () => {
  const pending = (sentAt: number) => ({
    reference: REFERENCE,
    owner: 'member-a',
    principal: 'auth-a',
    sentAt,
  })
  afterEach(() => vi.useRealTimers())

  it('[8.17-CLIENT-05] waits for a request that is still on its way', async () => {
    vi.useFakeTimers()
    const client = api({ status: refused(404) })
    const settled = settlePendingDeletion(client, pending(Date.now()))
    await vi.advanceTimersByTimeAsync(5_000)
    vi.mocked(client.apiV1AccountDeletionStatusPost).mockResolvedValue(STATUS as never)
    await vi.advanceTimersByTimeAsync(5_000)
    await expect(settled).resolves.toEqual({
      kind: 'accepted',
      receipt: { reference: REFERENCE, ...STATUS },
    })
  })

  it.each([
    ['a reference nobody knows', 404, 'never_accepted'],
    ['a server that does not answer', 503, 'unknown'],
  ])(
    '[8.17-CLIENT-06] settles %s once the request can no longer arrive',
    async (_label, status, kind) => {
      vi.useFakeTimers()
      const settled = settlePendingDeletion(
        api({ status: refused(status) }),
        pending(Date.now())
      )
      await vi.advanceTimersByTimeAsync(130_000)
      await expect(settled).resolves.toEqual({ kind })
    }
  )

  it.each([
    null,
    '',
    'x',
    '{}',
    '{"reference":"r","owner":"","principal":"p","sentAt":1}',
  ])('[8.17-CLIENT-07] ignores a stored value it did not write: %s', (raw) => {
    expect(parsePendingDeletions(raw)).toEqual([])
  })

  it('[8.17-CLIENT-12] reads one record or a list, and keeps the good ones of a damaged list', () => {
    const [first, second] = ['r-1', 'r-2'].map((reference) => ({
      reference,
      owner: 'member',
      principal: 'auth',
      sentAt: 1,
    }))
    expect(parsePendingDeletions(JSON.stringify(first))).toEqual([first])
    expect(parsePendingDeletions(JSON.stringify([first, {}, null, second]))).toEqual([
      first,
      second,
    ])
  })
})

describe('storageKeyNames (Story 8.17 AC14)', () => {
  it.each([
    ['couturecast.planner-time-slots.v2.user-1', true],
    ['couture-cast-ritual%3Amember%3Auser-1%3Aen-US%3Alatest.json', true],
    ['couturecast.style-piece.%255B%2522user-1%2522%255D', true],
    ['couturecast.planner-time-slots.v2.user-10', false],
    ['couturecast.planner-time-slots.v2.other-user-1', false],
    ['couturecast.guest-preview', false],
    ['couturecast.%E0%A4%A.user-2', false],
  ])('[8.17-CLIENT-08] %s belongs to user-1: %s', (key, expected) => {
    expect(storageKeyNames(key, 'user-1')).toBe(expected)
  })
})

describe('a refused member call (Story 8.17 AC7)', () => {
  it.each([
    [401, ['bearer-a']],
    [403, []],
    [200, []],
  ])('[8.17-CLIENT-09] a %s reports %j', async (status, reported) => {
    const heard: string[] = []
    const stop = onMemberDenial((bearer) => heard.push(bearer))
    const client = createApiClient('https://api.test', {
      accessToken: 'bearer-a',
      fetchApi: () => Promise.resolve(Response.json({}, { status })),
    })
    await client.apiV1UserProfileGet().catch(() => undefined)
    stop()
    await client.apiV1UserProfileGet().catch(() => undefined)
    expect(heard).toEqual(reported)
  })
})
