// Learning path Step 88: Wear log.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-88-wear-log
import { describe, expect, it } from 'vitest'
import { generateHttpOpenApiDocument } from '../src/contracts/http/openapi'
import {
  wearLogInputSchema,
  wearLogStatusInputSchema,
  wearLogUndoInputSchema,
} from '../src/contracts/http/wear-log'

const status = {
  selection: {
    kind: 'today',
    outfitId: 'morning',
    weather: 'clear',
    title: ' Morning outfit ',
    composition: [{ slotIndex: 0, category: 'top', kind: 'garment', itemId: 'my-top' }],
  },
  timeZone: 'America/Chicago',
}

describe('wear log HTTP contract', () => {
  it('accepts the owned selection and a receipt bound to a calendar day', () => {
    expect(wearLogStatusInputSchema.parse(status).selection).toMatchObject({
      title: 'Morning outfit',
      composition: status.selection.composition,
    })
    const input = { ...status, wornOn: '2026-11-20' }
    expect(wearLogInputSchema.parse(input).wornOn).toBe(input.wornOn)
    expect(wearLogUndoInputSchema.safeParse(input).success).toBe(false)
    expect(
      wearLogUndoInputSchema.safeParse({
        ...input,
        actionId: '00000000-0000-4000-8000-000000000731',
      }).success
    ).toBe(true)
  })

  it.each([
    { ...status, timeZone: '+02:00' },
    { ...status, timeZone: 'Invalid/Zone' },
    { ...status, userId: 'other-member' },
    {
      ...status,
      selection: {
        ...status.selection,
        composition: [{ ...status.selection.composition[0], slotIndex: 1 }],
      },
    },
    { ...status, selection: { kind: 'saved-look', savedLookId: 'look\u0000private' } },
  ])('rejects an invalid status input %#', (input) => {
    expect(wearLogStatusInputSchema.safeParse(input).success).toBe(false)
  })

  it('publishes bearer auth, private caching, and stale conflicts for mutations', () => {
    const paths = generateHttpOpenApiDocument().paths
    const operations = [
      paths?.['/api/v1/wardrobe/wear-log/status']?.post,
      paths?.['/api/v1/wardrobe/wear-log']?.put,
      paths?.['/api/v1/wardrobe/wear-log/undo']?.post,
    ]
    expect(operations.map((operation) => operation?.operationId)).toEqual([
      'getWearLogStatus',
      'logWear',
      'undoWear',
    ])
    for (const operation of operations) {
      expect(operation?.security).toEqual([{ bearerAuth: [] }])
      expect(operation?.responses?.['200']).toMatchObject({
        headers: { 'Cache-Control': { schema: { example: 'private, no-store' } } },
      })
    }
    expect(operations.map((operation) => Boolean(operation?.responses?.['409']))).toEqual(
      [false, true, true]
    )
  })
})
