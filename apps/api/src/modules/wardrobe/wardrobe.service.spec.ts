// Learning path Step 30: Smart tagging and comfort metadata.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-30-smart-tagging-and-comfort-metadata
// Learning path Step 58: Image uploads straight to storage.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#image-uploads-straight-to-storage
// Learning path Step 58: Hosted wardrobe workers and manual tagging.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#hosted-wardrobe-workers-and-manual-tagging
// Learning path Step 84: Suggested tags that are right.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-84-suggested-tags-that-are-right
import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common'
import type { PrismaClient } from '@prisma/client'
import {
  GARMENT_SUBTYPE_ANALYSIS_VERSION,
  GARMENT_TAGGING_ANALYSIS_VERSION,
} from '@couture/api-client/contracts/http'
import { createGarmentTagSuggestionSnapshotFixture } from '@couture/api-client/testing/wardrobe-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GuardianService } from '../guardian/guardian.service'
import type { RitualService } from '../personalization/ritual.service'
import type { TelemetryService } from '../telemetry/telemetry.service'
import { WardrobeService } from './wardrobe.service'
import type { SupabaseWardrobeStorageAdapter } from './wardrobe-storage.adapter'
import type { WardrobeProcessingQueue } from './wardrobe-processing.queue'

describe('WardrobeService Smart Tagging Operations', () => {
  const fixedNow = new Date('2026-08-05T12:00:00.000Z')
  const mockFindFirst = vi.fn()
  const mockUpdate = vi.fn()
  const mockUpdateMany = vi.fn()
  const mockFindUniqueOrThrow = vi.fn()
  const mockSignReadUrl = vi.fn()
  const mockTransaction = vi.fn()

  const mockPrisma = {
    garmentItem: {
      findFirst: mockFindFirst,
      update: mockUpdate,
      updateMany: mockUpdateMany,
      findUniqueOrThrow: mockFindUniqueOrThrow,
    },
    $queryRaw: vi.fn().mockResolvedValue([]),
    $transaction: mockTransaction,
  } as unknown as PrismaClient

  const mockCaptureEvent = vi.fn()
  const mockInvalidateUserCache = vi.fn()
  const mockAssertWardrobeUploadAllowed = vi.fn()

  const mockTelemetryService = {
    captureEvent: mockCaptureEvent,
  } as unknown as TelemetryService

  const mockGuardianService = {
    assertWardrobeUploadAllowed: mockAssertWardrobeUploadAllowed,
  } as unknown as GuardianService

  const mockStorage = {
    signReadUrl: mockSignReadUrl,
  } as unknown as SupabaseWardrobeStorageAdapter

  const mockProcessingQueue = {} as unknown as WardrobeProcessingQueue

  const mockRitualService = {
    invalidateUserCache: mockInvalidateUserCache,
  } as unknown as RitualService

  const service = new WardrobeService(
    mockPrisma,
    mockTelemetryService,
    mockGuardianService,
    mockStorage,
    mockProcessingQueue,
    mockRitualService
  )

  beforeEach(() => {
    mockFindFirst.mockReset()
    mockUpdate.mockReset()
    mockUpdateMany.mockReset()
    mockFindUniqueOrThrow.mockReset()
    mockSignReadUrl.mockReset().mockResolvedValue('https://example.com/read.png')
    mockCaptureEvent.mockReset().mockResolvedValue(undefined)
    mockInvalidateUserCache.mockReset().mockResolvedValue(true)
    mockAssertWardrobeUploadAllowed.mockReset().mockResolvedValue(undefined)
    mockTransaction
      .mockReset()
      .mockImplementation(
        async (callback: (tx: PrismaClient) => Promise<unknown>) =>
          await callback(mockPrisma as unknown as PrismaClient)
      )
  })

  it('throws NotFoundException for absent or cross-owner garment on suggestGarmentTags', async () => {
    mockFindFirst.mockResolvedValueOnce(null)
    await expect(
      service.suggestGarmentTags('user_1', 'teen', 'garment_missing')
    ).rejects.toThrow(NotFoundException)
  })

  it('throws ConflictException when suggesting tags for garment in processing status', async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: 'g_1',
      user_id: 'user_1',
      upload_status: 'processing',
      retention_status: 'active',
    })
    await expect(service.suggestGarmentTags('user_1', 'teen', 'g_1')).rejects.toThrow(
      ConflictException
    )
  })

  it('throws ServiceUnavailableException when tag suggestions are missing or invalid', async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: 'g_1',
      user_id: 'user_1',
      upload_status: 'awaiting_tags',
      retention_status: 'active',
      tag_suggestions: null,
    })
    await expect(service.suggestGarmentTags('user_1', 'teen', 'g_1')).rejects.toThrow(
      ServiceUnavailableException
    )
  })

  it('throws ServiceUnavailableException for a malformed stored suggestion snapshot', async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: 'g_invalid',
      user_id: 'user_1',
      upload_status: 'awaiting_tags',
      retention_status: 'active',
      tag_suggestions: { category: 'top' },
    })

    await expect(
      service.suggestGarmentTags('user_1', 'teen', 'g_invalid')
    ).rejects.toThrow(ServiceUnavailableException)
    expect(mockUpdateMany).not.toHaveBeenCalled()
  })

  it.each([false, true])(
    'serves v1 snapshots without subtype (opt-in: %s)',
    async (includeSubtype) => {
      const validSnapshot = createGarmentTagSuggestionSnapshotFixture({
        category: { confidence: 0.88 },
      })
      mockFindFirst.mockResolvedValueOnce({
        id: 'g_1',
        user_id: 'user_1',
        upload_status: 'awaiting_tags',
        retention_status: 'active',
        tag_suggestions: validSnapshot,
      })

      const res = await service.suggestGarmentTags(
        'user_1',
        'teen',
        'g_1',
        includeSubtype
      )
      expect(res.data).toMatchObject({
        garmentId: 'g_1',
        analysisVersion: validSnapshot.analysisVersion,
        suggestions: { category: { value: 'top' } },
      })
      // The original wire shape (R4): a client from before manual mode rejects an unknown key.
      expect(res.data).not.toHaveProperty('mode')
      expect(res.data).not.toHaveProperty('suggestions.subtype')
      expect(Object.keys(res.data).toSorted()).toEqual([
        'analysisVersion',
        'garmentId',
        'suggestions',
      ])
    }
  )

  it('serves a v2 subtype only to opted-in clients while keeping the legacy literal', async () => {
    const { category, material, comfortRange } =
      createGarmentTagSuggestionSnapshotFixture()
    const subtype = { value: 'tank', confidence: 0.42, isConfident: false }
    mockFindFirst.mockResolvedValue({
      id: 'g_1',
      user_id: 'user_1',
      upload_status: 'awaiting_tags',
      retention_status: 'active',
      tag_suggestions: {
        analysisVersion: GARMENT_SUBTYPE_ANALYSIS_VERSION,
        category,
        material,
        comfortRange,
        subtype,
      },
    })
    const data = {
      garmentId: 'g_1',
      analysisVersion: GARMENT_TAGGING_ANALYSIS_VERSION,
      suggestions: { category, material, comfortRange },
    }

    await expect(service.suggestGarmentTags('user_1', 'teen', 'g_1')).resolves.toEqual({
      data,
    })
    await expect(
      service.suggestGarmentTags('user_1', 'teen', 'g_1', true)
    ).resolves.toEqual({
      data: { ...data, suggestions: { ...data.suggestions, subtype } },
    })
    expect(mockUpdateMany).not.toHaveBeenCalled()
  })

  it('answers manual mode, with no suggestions, for a garment a model-less worker processed', async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: 'g_manual',
      user_id: 'user_1',
      upload_status: 'awaiting_tags',
      retention_status: 'active',
      tag_suggestions: null,
      tagging_failure_code: 'TAGGING_MANUAL_MODE',
    })

    const res = await service.suggestGarmentTags('user_1', 'teen', 'g_manual', true)

    expect(res).toEqual({ data: { mode: 'manual', garmentId: 'g_manual' } })
  })

  it.each([
    'TAGGING_INFERENCE_FAILED',
    'TAGGING_OUTPUT_INVALID',
    'LEGACY_TAGS_REQUIRED',
    null,
  ])('keeps 503 for an empty snapshot with failure code %s', async (code) => {
    mockFindFirst.mockResolvedValueOnce({
      id: 'g_failed',
      user_id: 'user_1',
      upload_status: 'awaiting_tags',
      retention_status: 'active',
      tag_suggestions: null,
      tagging_failure_code: code,
    })

    await expect(
      service.suggestGarmentTags('user_1', 'teen', 'g_failed')
    ).rejects.toThrow(ServiceUnavailableException)
  })

  it('returns current response without DB write when ready garment receives identical update', async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: 'g_ready',
      user_id: 'user_1',
      upload_status: 'ready',
      retention_status: 'active',
      category: 'top',
      material: 'cotton',
      comfort_range: 'mild',
      object_path: 'wardrobe/user_1/g_ready.png',
      mime_type: 'image/png',
      file_size_bytes: 1024,
      tagging_telemetry_emitted_at: null,
      created_at: fixedNow,
    })

    const res = await service.updateGarmentTags('user_1', 'teen', 'g_ready', {
      category: 'top',
      material: 'cotton',
      comfortRange: 'mild',
    })

    expect(res.data.status).toBe('ready')
    expect(mockUpdateMany).not.toHaveBeenCalled()
    expect(mockCaptureEvent).not.toHaveBeenCalled()
    expect(mockInvalidateUserCache).not.toHaveBeenCalled()
  })

  it('updates awaiting_tags garment to ready, emits telemetry, and invalidates cache', async () => {
    const validSnapshot = createGarmentTagSuggestionSnapshotFixture({
      category: { confidence: 0.88 },
    })

    mockFindFirst.mockResolvedValueOnce({
      id: 'g_awaiting',
      user_id: 'user_1',
      upload_status: 'awaiting_tags',
      retention_status: 'active',
      tag_suggestions: validSnapshot,
      category: null,
      material: null,
      comfort_range: null,
      object_path: 'wardrobe/user_1/g_awaiting.png',
      mime_type: 'image/png',
      file_size_bytes: 2048,
      tagging_telemetry_emitted_at: null,
      created_at: fixedNow,
    })

    mockUpdateMany.mockResolvedValueOnce({ count: 1 })
    mockFindUniqueOrThrow.mockResolvedValueOnce({
      id: 'g_awaiting',
      user_id: 'user_1',
      upload_status: 'ready',
      retention_status: 'active',
      category: 'top',
      material: 'silk', // overridden
      comfort_range: 'warm', // overridden
      tags_confirmed_at: fixedNow,
      object_path: 'wardrobe/user_1/g_awaiting.png',
      mime_type: 'image/png',
      file_size_bytes: 2048,
      created_at: fixedNow,
    })

    const res = await service.updateGarmentTags('user_1', 'teen', 'g_awaiting', {
      category: 'top',
      material: 'silk',
      comfortRange: 'warm',
    })

    expect(res.data.status).toBe('ready')
    expect(res.data.category).toBe('top')
    expect(res.data.material).toBe('silk')

    expect(mockUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'g_awaiting',
          user_id: 'user_1',
          upload_status: 'awaiting_tags',
        }) as unknown,
        data: expect.objectContaining({
          upload_status: 'ready',
          tagging_telemetry_emitted_at: expect.any(Date) as unknown,
        }) as unknown,
      })
    )

    expect(mockCaptureEvent).toHaveBeenCalledWith(
      'user_1',
      'garment_tagging_completed',
      expect.objectContaining({
        garmentId: 'g_awaiting',
        wasOverridden: true,
        overrideFields: ['material', 'comfort_range'],
      })
    )
    expect(mockInvalidateUserCache).toHaveBeenCalledWith('user_1')
  })
})
