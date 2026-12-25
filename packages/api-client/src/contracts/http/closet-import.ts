import { z } from 'zod'
import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import { isoTimestampSchema, type RegisteredCommonHttpSchemas } from './common'
import { FLAT_LAY_MAX_MASK_BYTES, flatLayTagsSchema } from './flat-lay'
import { garmentColorFamilyEnum, garmentItemWireSchema } from './wardrobe'

export const CLOSET_IMPORT_SOURCES_PATH = '/api/v1/wardrobe/imports/sources'
export const CLOSET_IMPORT_REVIEW_PATH = '/api/v1/wardrobe/imports/review'
export const CLOSET_IMPORT_CONFIRM_PATH = '/api/v1/wardrobe/imports/confirm'
export const CLOSET_IMPORT_MAX_PIECES = 5
export const CLOSET_IMPORT_MAX_MATCHES = 3
export const CLOSET_IMPORT_MAX_PHOTO_BYTES = 600 * 1024
export const CLOSET_IMPORT_MIN_PHOTO_EDGE = 256
export const CLOSET_IMPORT_LIFETIME_MS = 15 * 60_000

const base64Image = (maxBytes: number) =>
  z
    .base64()
    .min(4)
    .max(Math.ceil(maxBytes / 3) * 4)

export const closetImportSourceIdEnum = z.enum(['fixture'])
export const closetImportSourceKindEnum = z.enum(['outfit_photo', 'catalog', 'receipt'])

export const closetImportSourcesResponseSchema = z
  .object({
    sources: z.array(
      z
        .object({ id: closetImportSourceIdEnum, kind: closetImportSourceKindEnum })
        .strict()
    ),
  })
  .strict()

export const closetImportReviewInputSchema = z
  .object({ sourceId: closetImportSourceIdEnum })
  .strict()

const candidateKeySchema = z
  .object({ id: z.uuid(), token: z.string().min(1).max(1024) })
  .strict()

export const closetImportReviewResponseSchema = z
  .object({
    draftId: z.uuid(),
    sourceKind: closetImportSourceKindEnum,
    expiresAt: isoTimestampSchema,
    candidates: z
      .array(
        candidateKeySchema.extend({
          label: z.string().min(1).max(120),
          brand: z.string().min(1).max(80).nullable(),
          colorFamily: garmentColorFamilyEnum.nullable(),
          tags: flatLayTagsSchema,
          preview: base64Image(FLAT_LAY_MAX_MASK_BYTES).nullable(),
          possibleMatches: z.array(garmentItemWireSchema).max(CLOSET_IMPORT_MAX_MATCHES),
        })
      )
      .min(1)
      .max(CLOSET_IMPORT_MAX_PIECES),
  })
  .strict()

export const closetImportConfirmInputSchema = z
  .object({
    items: z
      .array(
        candidateKeySchema.extend({
          tags: flatLayTagsSchema,
          photo: base64Image(CLOSET_IMPORT_MAX_PHOTO_BYTES).optional(),
        })
      )
      .min(1)
      .max(CLOSET_IMPORT_MAX_PIECES),
  })
  .strict()

export const closetImportFailureCodeEnum = z.enum([
  'IMPORT_SAVE_FAILED',
  'IMPORT_PHOTO_INVALID',
  'IMPORT_KEY_REUSED',
  'IMPORT_UNAVAILABLE',
  'IMPORT_DRAFT_ENDED',
])

export const closetImportResultSchema = z.discriminatedUnion('status', [
  z
    .object({
      id: z.uuid(),
      status: z.literal('saved'),
      garment: garmentItemWireSchema,
    })
    .strict(),
  z.object({ id: z.uuid(), status: z.literal('in_progress') }).strict(),
  z
    .object({
      id: z.uuid(),
      status: z.literal('failed'),
      code: closetImportFailureCodeEnum,
    })
    .strict(),
])

export const closetImportConfirmResponseSchema = z
  .object({
    results: z.array(closetImportResultSchema).min(1).max(CLOSET_IMPORT_MAX_PIECES),
  })
  .strict()

export type ClosetImportSourceId = z.infer<typeof closetImportSourceIdEnum>
export type ClosetImportSourceKind = z.infer<typeof closetImportSourceKindEnum>
export type ClosetImportSources = z.infer<typeof closetImportSourcesResponseSchema>
export type ClosetImportReview = z.infer<typeof closetImportReviewResponseSchema>
export type ClosetImportSelection = z.infer<typeof closetImportConfirmInputSchema>
export type ClosetImportFailureCode = z.infer<typeof closetImportFailureCodeEnum>
export type ClosetImportResult = z.infer<typeof closetImportResultSchema>
export type ClosetImportConfirmation = z.infer<typeof closetImportConfirmResponseSchema>

export function registerClosetImportContracts(
  registry: OpenAPIRegistry,
  common: RegisteredCommonHttpSchemas
) {
  const sources = registry.register(
    'ClosetImportSources',
    closetImportSourcesResponseSchema
  )
  const reviewInput = registry.register(
    'ClosetImportReviewInput',
    closetImportReviewInputSchema
  )
  const review = registry.register('ClosetImportReview', closetImportReviewResponseSchema)
  const selection = registry.register(
    'ClosetImportSelection',
    closetImportConfirmInputSchema
  )
  const confirmation = registry.register(
    'ClosetImportConfirmation',
    closetImportConfirmResponseSchema
  )
  const headers = z.object({ 'Cache-Control': z.literal('private, no-store') })
  const json = (schema: z.ZodType) => ({ 'application/json': { schema } })
  const response = (description: string, schema: z.ZodType) => ({
    description,
    headers,
    content: json(schema),
  })
  const route = { tags: ['wardrobe'], security: [{ bearerAuth: [] }] }
  const signedOut = response(
    'Missing or invalid authentication.',
    common.unauthorizedHttpErrorSchema
  )
  const restricted = response(
    'Account is restricted from wardrobe uploads.',
    common.forbiddenHttpErrorSchema
  )
  const disabled = {
    description: 'IMPORT_DISABLED when the source is off.',
    headers,
  }

  registry.registerPath({
    ...route,
    method: 'get',
    path: CLOSET_IMPORT_SOURCES_PATH,
    operationId: 'listClosetImportSources',
    summary: 'List the import sources open to this member',
    responses: {
      200: response('Open sources. Empty when imports are off.', sources),
      401: signedOut,
      403: restricted,
    },
  })
  registry.registerPath({
    ...route,
    method: 'post',
    path: CLOSET_IMPORT_REVIEW_PATH,
    operationId: 'reviewClosetImport',
    summary: 'Return the pieces of one import source for review',
    request: { body: { required: true, content: json(reviewInput) } },
    responses: {
      200: response('One to five pieces that expire in 15 minutes.', review),
      400: response('IMPORT_INVALID.', common.badRequestHttpErrorSchema),
      401: signedOut,
      403: restricted,
      503: disabled,
    },
  })
  registry.registerPath({
    ...route,
    method: 'post',
    path: CLOSET_IMPORT_CONFIRM_PATH,
    operationId: 'confirmClosetImport',
    summary: 'Save the kept pieces and report the outcome of each',
    request: { body: { required: true, content: json(selection) } },
    responses: {
      200: response('One result per piece, in request order.', confirmation),
      400: response(
        'IMPORT_INVALID for an invalid or stale selection.',
        common.badRequestHttpErrorSchema
      ),
      401: signedOut,
      403: restricted,
      413: { description: 'Selection exceeds the request limit.', headers },
      503: disabled,
    },
  })
}
