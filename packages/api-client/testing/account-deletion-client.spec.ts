// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
import { describe, expect, it, vi } from 'vitest'
import { readAccountDeletionStatus, submitAccountDeletion } from '../src'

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
