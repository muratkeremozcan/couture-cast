import './zod-openapi'
import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import { z } from 'zod'
import { nonEmptyStringSchema, type RegisteredCommonHttpSchemas } from './common'
import { ianaTimeZoneSchema } from './community'
import {
  savedLookCompositionSlotInputSchema,
  savedLookTitleInputSchema,
  validateSavedLookSlotOrder,
} from './saved-looks'
import { weatherConditionSchema } from './weather'

// eslint-disable-next-line no-control-regex -- The OpenAPI pattern must reject the null byte.
const nullByteFreePattern = /^[^\u0000]*$/
const selectionIdSchema = nonEmptyStringSchema
  .max(128)
  .regex(nullByteFreePattern, 'Identifiers must not contain a null byte.')
export const wearLogTimeZoneSchema = ianaTimeZoneSchema
  .max(128)
  .regex(/^[A-Za-z]/, 'Time zone must be a valid IANA zone identifier.')

export const todayWearSelectionSchema = z
  .object({
    kind: z.literal('today'),
    outfitId: selectionIdSchema,
    weather: weatherConditionSchema,
    title: savedLookTitleInputSchema,
    composition: z
      .array(
        savedLookCompositionSlotInputSchema.extend({
          itemId: selectionIdSchema,
          label: z
            .string()
            .max(120)
            .regex(nullByteFreePattern, 'Labels must not contain a null byte.')
            .nullable()
            .optional(),
        })
      )
      .min(1)
      .max(12),
  })
  .strict()
  .superRefine(({ composition }, ctx) => validateSavedLookSlotOrder(composition, ctx))
  .openapi('TodayWearSelection', {
    description:
      'Today wear selection. Composition slotIndex values must be unique and sequential starting from 0.',
  })

const savedLookWearSelectionSchema = z
  .object({
    kind: z.literal('saved-look'),
    savedLookId: selectionIdSchema,
  })
  .strict()
  .openapi('SavedLookWearSelection')

export const wearLogSelectionSchema = z
  .discriminatedUnion('kind', [todayWearSelectionSchema, savedLookWearSelectionSchema])
  .openapi('WearLogSelection')

const dateSchema = z.iso
  .date()
  .describe('The member-local date from the wear status read.')

export const wearLogStatusInputSchema = z
  .object({
    selection: wearLogSelectionSchema,
    timeZone: wearLogTimeZoneSchema,
  })
  .strict()

export const wearLogInputSchema = wearLogStatusInputSchema.extend({ wornOn: dateSchema })
export const wearLogUndoInputSchema = wearLogInputSchema.extend({ actionId: z.uuid() })

export const wearLogResponseSchema = z
  .object({
    data: z
      .object({
        wornOn: dateSchema,
        logged: z.boolean(),
        savedLookId: selectionIdSchema.nullable(),
        actionId: z.uuid().nullable(),
      })
      .strict(),
  })
  .strict()

export type WearLogSelection = z.input<typeof wearLogSelectionSchema>
export type ParsedWearLogSelection = z.output<typeof wearLogSelectionSchema>
export type WearLogStatusInput = z.output<typeof wearLogStatusInputSchema>
export type WearLogInput = z.output<typeof wearLogInputSchema>
export type WearLogUndoInput = z.output<typeof wearLogUndoInputSchema>
export type WearLogResponse = z.output<typeof wearLogResponseSchema>

export function wearLogSelectionKey(selection: WearLogSelection): string {
  if (selection.kind === 'saved-look') return `saved-look:${selection.savedLookId}`
  const slots = [...selection.composition]
    .sort((left, right) => left.slotIndex - right.slotIndex)
    .map(({ category, kind, itemId }) => [category, kind, itemId])
  return `today:${JSON.stringify(slots)}`
}

export function registerWearLogContracts(
  registry: OpenAPIRegistry,
  common: RegisteredCommonHttpSchemas
) {
  const inputs = [
    [
      'post',
      '/status',
      'getWearLogStatus',
      'Read today’s wear status',
      registry.register('WearLogStatusInput', wearLogStatusInputSchema),
    ],
    [
      'put',
      '',
      'logWear',
      'Log a selection as worn today',
      registry.register('WearLogInput', wearLogInputSchema),
    ],
    [
      'post',
      '/undo',
      'undoWear',
      'Undo a specific wear action',
      registry.register('WearLogUndoInput', wearLogUndoInputSchema),
    ],
  ] as const
  const response = registry.register('WearLogResponse', wearLogResponseSchema)
  const json = (schema: z.ZodType) => ({ 'application/json': { schema } })
  const headers = z.object({
    'Cache-Control': z.string().openapi({ example: 'private, no-store' }),
  })

  for (const [method, suffix, operationId, summary, schema] of inputs) {
    registry.registerPath({
      method,
      path: `/api/v1/wardrobe/wear-log${suffix}`,
      operationId,
      summary,
      tags: ['wardrobe'],
      security: [{ bearerAuth: [] }],
      request: { body: { required: true, content: json(schema) } },
      responses: {
        200: { description: 'Current wear state.', headers, content: json(response) },
        400: {
          description: 'Invalid wear log input.',
          headers,
          content: json(common.badRequestHttpErrorSchema),
        },
        401: {
          description: 'Missing or invalid authentication.',
          headers,
          content: json(common.unauthorizedHttpErrorSchema),
        },
        403: {
          description: 'Guardian consent is required for owned garments.',
          headers,
          content: json(common.forbiddenHttpErrorSchema),
        },
        404: {
          description: 'A garment or saved look is unavailable.',
          headers,
          content: json(common.notFoundHttpErrorSchema),
        },
        ...(suffix !== '/status' && {
          409: {
            description: 'The worn date or action receipt is stale.',
            headers,
            content: json(common.conflictHttpErrorSchema),
          },
        }),
      },
    })
  }
}
