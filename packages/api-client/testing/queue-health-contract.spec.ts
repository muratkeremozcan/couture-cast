// Story 8.3 AC4 test owner: the queue health response is one of two shapes, split on countsStatus
// Learning path Step 106: Community backend correctness (story 8.3, queue health counts).
import { describe, expect, it } from 'vitest'
import {
  generateHttpOpenApiDocument,
  queueHealthAvailableResponseSchema,
  queueHealthResponseSchema,
  queueHealthUnavailableResponseSchema,
} from '../src/contracts/http'

const counts = { waiting: 1, active: 0, completed: 2, failed: 0, delayed: 1, paused: 0 }

const available = {
  status: 'ok',
  queues: ['alerts', 'community-moderation'],
  countsStatus: 'available',
  queueCounts: { alerts: counts, 'community-moderation': counts },
  metrics: { waiting: 2, active: 0, completed: 4, failed: 0, delayed: 2, paused: 0 },
} as const

const unavailable = {
  status: 'ok',
  queues: ['alerts', 'community-moderation'],
  countsStatus: 'unavailable',
  metrics: {},
} as const

describe('8.3 queue health contract', () => {
  it('8.3-UNIT-041 accepts both stated shapes and narrows on countsStatus', () => {
    const read = queueHealthResponseSchema.parse(available)
    expect(read.countsStatus).toBe('available')
    if (read.countsStatus === 'available')
      expect(read.queueCounts['community-moderation']).toEqual(counts)
    expect(queueHealthResponseSchema.parse(unavailable)).toEqual(unavailable)
  })

  it('8.3-UNIT-042 rejects an available response without queueCounts', () => {
    const missing: Record<string, unknown> = { ...available }
    delete missing.queueCounts
    expect(queueHealthResponseSchema.safeParse(missing).success).toBe(false)
    expect(queueHealthAvailableResponseSchema.safeParse(missing).success).toBe(false)
  })

  it('8.3-UNIT-042 rejects an available response whose queue misses one of the six counts', () => {
    const partial: Record<string, unknown> = { ...counts }
    delete partial.paused
    const body = { ...available, queueCounts: { alerts: partial } }
    expect(queueHealthResponseSchema.safeParse(body).success).toBe(false)
  })

  it('8.3-UNIT-043 rejects an unavailable response that carries queueCounts', () => {
    const body = { ...unavailable, queueCounts: { alerts: counts } }
    expect(queueHealthResponseSchema.safeParse(body).success).toBe(false)
    expect(queueHealthUnavailableResponseSchema.safeParse(body).success).toBe(false)
  })

  it('8.3-UNIT-043 rejects an unavailable response whose metrics carry a count', () => {
    const body = { ...unavailable, metrics: { waiting: 0 } }
    expect(queueHealthResponseSchema.safeParse(body).success).toBe(false)
  })

  it('8.3-UNIT-043 rejects a countsStatus outside the two stated values', () => {
    expect(
      queueHealthResponseSchema.safeParse({ ...unavailable, countsStatus: 'partial' })
        .success
    ).toBe(false)
  })

  it('8.3-UNIT-044 publishes both shapes and the union in the OpenAPI document', () => {
    const schemas = generateHttpOpenApiDocument().components?.schemas ?? {}
    expect(schemas).toHaveProperty('QueueHealthAvailableResponse')
    expect(schemas).toHaveProperty('QueueHealthUnavailableResponse')
    type Member = {
      properties?: Record<string, { enum?: string[] }>
      required?: string[]
      additionalProperties?: unknown
    }
    const union = schemas.QueueHealthResponse as { oneOf?: Member[] }
    expect(union.oneOf).toHaveLength(2)
    const byStatus: Record<string, Member> = {}
    for (const member of union.oneOf ?? [])
      byStatus[member.properties?.countsStatus?.enum?.join(',') ?? 'none'] = member
    expect(byStatus.available?.required).toContain('queueCounts')
    expect(byStatus.unavailable?.properties).not.toHaveProperty('queueCounts')
    expect(byStatus.unavailable?.additionalProperties).toBe(false)
  })
})
