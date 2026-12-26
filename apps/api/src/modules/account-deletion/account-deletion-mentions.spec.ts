// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
import type { Prisma } from '@prisma/client'
import { describe, expect, it, vi } from 'vitest'
import { removeAddressMentions, withoutMentions } from './account-deletion-mentions.js'

describe('withoutMentions (Story 8.17)', () => {
  it('[8.17-UNIT-20] removes whole strings and keys, and keeps a longer id that starts the same', () => {
    const isMember = (text: string) => text === 'user-1'
    expect(
      withoutMentions(
        {
          first: 'user-1',
          second: 'user-10',
          list: ['user-1', 'user-2', { 'user-1': 5, count: 3 }],
          nested: { owner: 'user-1', kept: null, flag: true },
        },
        isMember
      )
    ).toEqual({
      second: 'user-10',
      list: ['user-2', { count: 3 }],
      nested: { kept: null, flag: true },
    })
  })
})

describe('removeAddressMentions (Story 8.17)', () => {
  /** What is written back for each queued mail, or nothing when the row is left alone. */
  async function rewritten(address: string, body: Prisma.JsonValue) {
    const $executeRaw = vi.fn().mockResolvedValue(1)
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'mail-1', owner: 'teen-1', body }]),
      $executeRaw,
    } as unknown as Prisma.TransactionClient
    await removeAddressMentions(tx, { address, ids: ['mail-1'], since: new Date() })
    const call = $executeRaw.mock.calls[0] as unknown[] | undefined
    const written = call?.find((part) => typeof part === 'string' && part.startsWith('{'))
    return typeof written === 'string' ? (JSON.parse(written) as unknown) : undefined
  }

  it('[8.17-UNIT-21] removes the address, text around it and the invitation link', async () => {
    expect(
      await rewritten('ann@example.com', {
        to: 'Ann@Example.com',
        html: '<p>Hello ann@example.com.</p>',
        invitationLink: 'https://web.test/guardian/accept?token=abc',
        teenId: 'teen-1',
      })
    ).toEqual({ teenId: 'teen-1' })
  })

  it.each([
    ['a longer local part', 'joann@example.com'],
    ['a plus tag', 'x+ann@example.com'],
    ['a longer domain', 'ann@example.com.au'],
    ['a longer top-level domain', 'ann@example.community'],
  ])('[8.17-UNIT-22] leaves %s alone', async (_label, other) => {
    expect(await rewritten('ann@example.com', { to: other })).toBeUndefined()
  })

  it('[8.17-UNIT-23] reads pattern characters in the address literally', async () => {
    expect(await rewritten('a.b@example.com', { to: 'aXb@example.com' })).toBeUndefined()
  })
})
