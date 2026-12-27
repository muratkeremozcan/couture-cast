// Story 8.17 owner: the member account deletion contract shared by web, mobile and the API.
import './zod-openapi'
import { type OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import { z } from 'zod'
import { isoTimestampSchema, type RegisteredCommonHttpSchemas } from './common'

/** The client creates it, so a client that lost the answer can still read the status. */
const accountDeletionReferenceSchema = z
  .uuid()
  .describe('A random UUID the client creates for this request and keeps private.')

/**
 * What the member has to know about billing before they continue. `store` is a live App Store or
 * Google Play subscription that will renew, which only the member can cancel. `web` is a live
 * website subscription, which ends with the account.
 */
export const accountDeletionSubscriptionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }).strict(),
  z
    .object({ kind: z.literal('store'), store: z.enum(['app_store', 'play_store']) })
    .strict(),
  z.object({ kind: z.literal('web') }).strict(),
])

export const accountDeletionNoticeResponseSchema = z
  .object({ subscription: accountDeletionSubscriptionSchema })
  .strict()

export const accountDeletionStateSchema = z.enum(['in_progress', 'held', 'complete'])

/** Dates and a state only: the status link works for whoever holds it, so it names nobody. */
const statusShape = {
  state: accountDeletionStateSchema,
  requestedAt: isoTimestampSchema,
  completeBy: isoTimestampSchema,
  completedAt: isoTimestampSchema.nullable(),
}

export const accountDeletionStatusResponseSchema = z.object(statusShape).strict()

export const accountDeletionReceiptResponseSchema = z
  .object({ reference: accountDeletionReferenceSchema, ...statusShape })
  .strict()

export const accountDeletionInputSchema = z
  .object({ reference: accountDeletionReferenceSchema })
  .strict()

/** The one refusal the clients act on: the member has to enter a new code. */
export const ACCOUNT_DELETION_CODE_REQUIRED = 'deletion_code_required'

export const accountDeletionCodeRequiredErrorSchema = z
  .object({
    statusCode: z.literal(403),
    code: z.literal(ACCOUNT_DELETION_CODE_REQUIRED),
    message: z.string().min(1),
  })
  .strict()

export type AccountDeletionSubscription = z.infer<
  typeof accountDeletionSubscriptionSchema
>
export type AccountDeletionNoticeResponse = z.infer<
  typeof accountDeletionNoticeResponseSchema
>
export type AccountDeletionState = z.infer<typeof accountDeletionStateSchema>
export type AccountDeletionStatusResponse = z.infer<
  typeof accountDeletionStatusResponseSchema
>
export type AccountDeletionReceiptResponse = z.infer<
  typeof accountDeletionReceiptResponseSchema
>
export type AccountDeletionInput = z.infer<typeof accountDeletionInputSchema>

export function registerAccountDeletionContracts(
  registry: OpenAPIRegistry,
  commonSchemas: RegisteredCommonHttpSchemas
) {
  const notice = registry.register(
    'AccountDeletionNoticeResponse',
    accountDeletionNoticeResponseSchema
  )
  const status = registry.register(
    'AccountDeletionStatusResponse',
    accountDeletionStatusResponseSchema
  )
  const receipt = registry.register(
    'AccountDeletionReceiptResponse',
    accountDeletionReceiptResponseSchema
  )
  const input = registry.register('AccountDeletionInput', accountDeletionInputSchema)
  const codeRequired = registry.register(
    'AccountDeletionCodeRequiredError',
    accountDeletionCodeRequiredErrorSchema
  )
  const json = (description: string, schema: z.ZodType) => ({
    description,
    content: { 'application/json': { schema } },
  })
  const body = { required: true, content: { 'application/json': { schema: input } } }
  const unavailable = json(
    'The request could not be completed right now; nothing changed',
    commonSchemas.serviceUnavailableHttpErrorSchema
  )
  const invalid = json(
    'The reference is not a UUID',
    commonSchemas.badRequestHttpErrorSchema
  )
  const unauthorized = json(
    'Missing or invalid bearer token',
    commonSchemas.unauthorizedHttpErrorSchema
  )

  registry.registerPath({
    method: 'get',
    path: '/api/v1/account/deletion',
    tags: ['account'],
    summary: 'Read what the member has to know before deleting the account',
    description:
      'Names a live store subscription that will renew, or a live website subscription. Changes nothing.',
    security: [{ bearerAuth: [] }],
    responses: {
      200: json('Billing notice resolved', notice),
      401: unauthorized,
      503: unavailable,
    },
  })

  registry.registerPath({
    method: 'post',
    path: '/api/v1/account/deletion',
    tags: ['account'],
    summary: 'Delete the member account',
    description:
      'Accepts only a session whose `amr` claim shows an emailed code entered in the last 10 minutes. Signs the member out everywhere at once and deletes the rest within 7 days. A repeated request returns the first one.',
    security: [{ bearerAuth: [] }],
    request: { body },
    responses: {
      200: json('Deletion accepted, or already accepted', receipt),
      400: invalid,
      401: unauthorized,
      403: json('A new emailed code is needed; nothing changed', codeRequired),
      409: json(
        'The reference cannot be used; send the request with a new one',
        commonSchemas.conflictHttpErrorSchema
      ),
      503: unavailable,
    },
  })

  registry.registerPath({
    method: 'post',
    path: '/api/v1/account/deletion/status',
    tags: ['account'],
    summary: 'Read the state of a deletion by its private reference',
    description:
      'Public. The reference travels in the body so that it stays out of request logs. The answer holds a state and dates and no personal data.',
    request: { body },
    responses: {
      200: json('Deletion state', status),
      400: invalid,
      404: json('No deletion has this reference', commonSchemas.notFoundHttpErrorSchema),
      429: json(
        'Too many reads from this address',
        commonSchemas.tooManyRequestsHttpErrorSchema
      ),
    },
  })
}
