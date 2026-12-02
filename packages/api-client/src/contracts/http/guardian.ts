import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import { z } from 'zod'
import {
  isoTimestampSchema,
  nonEmptyStringSchema,
  type RegisteredCommonHttpSchemas,
} from './common'

export const consentLevelSchema = z.enum(['read_only', 'full_access'])

export const guardianInvitationInputSchema = z.object({
  teenId: nonEmptyStringSchema,
  guardianEmail: z.string().email(),
  consentLevel: consentLevelSchema.default('read_only'),
})

export const guardianInvitationResponseSchema = z.object({
  invitationId: nonEmptyStringSchema,
  teenId: nonEmptyStringSchema,
  guardianEmail: z.string().email(),
  consentLevel: consentLevelSchema,
  expiresAt: isoTimestampSchema,
  invitationLink: z.string().url(),
  deliveryQueued: z.boolean(),
})

export const guardianInvitationAcceptInputSchema = z.object({
  token: nonEmptyStringSchema,
})

export const guardianInvitationAcceptResponseSchema = z.object({
  teenId: nonEmptyStringSchema,
  teenEmail: z.string().email(),
  guardianId: nonEmptyStringSchema,
  guardianEmail: z.string().email(),
  consentLevel: consentLevelSchema,
  grantedAt: isoTimestampSchema,
})

export const guardianConsentRevokeInputSchema = z.object({
  guardianId: nonEmptyStringSchema,
  teenId: nonEmptyStringSchema,
})

export const guardianConsentRevokeResponseSchema = z.object({
  guardianId: nonEmptyStringSchema,
  teenId: nonEmptyStringSchema,
  revokedAt: isoTimestampSchema,
  remainingActiveGuardians: z.number().int().min(0),
  sessionInvalidated: z.boolean(),
  notificationQueued: z.boolean(),
})

export type ConsentLevel = z.infer<typeof consentLevelSchema>
export type GuardianInvitationInput = z.infer<typeof guardianInvitationInputSchema>
export type GuardianInvitationResponse = z.infer<typeof guardianInvitationResponseSchema>
export type GuardianInvitationAcceptInput = z.infer<
  typeof guardianInvitationAcceptInputSchema
>
export type GuardianInvitationAcceptResponse = z.infer<
  typeof guardianInvitationAcceptResponseSchema
>
export type GuardianConsentRevokeInput = z.infer<typeof guardianConsentRevokeInputSchema>
export type GuardianConsentRevokeResponse = z.infer<
  typeof guardianConsentRevokeResponseSchema
>

export function registerGuardianContracts(
  registry: OpenAPIRegistry,
  commonSchemas: RegisteredCommonHttpSchemas
) {
  const registeredGuardianInvitationInputSchema = registry.register(
    'GuardianInvitationInput',
    guardianInvitationInputSchema
  )
  const registeredGuardianInvitationResponseSchema = registry.register(
    'GuardianInvitationResponse',
    guardianInvitationResponseSchema
  )
  const registeredGuardianInvitationAcceptInputSchema = registry.register(
    'GuardianInvitationAcceptInput',
    guardianInvitationAcceptInputSchema
  )
  const registeredGuardianInvitationAcceptResponseSchema = registry.register(
    'GuardianInvitationAcceptResponse',
    guardianInvitationAcceptResponseSchema
  )
  const registeredGuardianConsentRevokeInputSchema = registry.register(
    'GuardianConsentRevokeInput',
    guardianConsentRevokeInputSchema
  )
  const registeredGuardianConsentRevokeResponseSchema = registry.register(
    'GuardianConsentRevokeResponse',
    guardianConsentRevokeResponseSchema
  )

  registry.registerPath({
    method: 'post',
    path: '/api/v1/guardian/invitations',
    tags: ['guardian'],
    summary: 'Invite a guardian for a teen account',
    description:
      "Creates a signed seven-day invitation token, queues an invitation email, and stores the invitation for later acceptance. Story 8.1: only the teen the invitation belongs to may call it, with that teen's verified bearer; the link goes back to that teen only.",
    security: [{ bearerAuth: [] }],
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: registeredGuardianInvitationInputSchema,
          },
        },
      },
    },
    responses: {
      201: {
        description: 'Guardian invitation created successfully',
        content: {
          'application/json': {
            schema: registeredGuardianInvitationResponseSchema,
          },
        },
      },
      400: {
        description:
          'Guardian invitation payload failed validation or the teen is not eligible',
        content: {
          'application/json': {
            schema: commonSchemas.badRequestHttpErrorSchema,
          },
        },
      },
      401: {
        description: 'Missing or unverifiable bearer',
        content: {
          'application/json': { schema: commonSchemas.unauthorizedHttpErrorSchema },
        },
      },
      403: {
        description: 'The bearer is not the teen the invitation names',
        content: {
          'application/json': { schema: commonSchemas.forbiddenHttpErrorSchema },
        },
      },
      404: {
        description: 'Teen account was not found',
        content: {
          'application/json': {
            schema: commonSchemas.notFoundHttpErrorSchema,
          },
        },
      },
    },
  })

  registry.registerPath({
    method: 'post',
    path: '/api/v1/guardian/accept',
    tags: ['guardian'],
    summary: 'Accept a guardian invitation',
    description:
      'Validates the signed invitation token, links or creates the guardian account, records consent, and queues confirmation emails. Story 8.1: the caller sends a verified bearer for the invited address; the guardian row is bound to that identity before consent is granted.',
    security: [{ bearerAuth: [] }],
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: registeredGuardianInvitationAcceptInputSchema,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Guardian invitation accepted successfully',
        content: {
          'application/json': {
            schema: registeredGuardianInvitationAcceptResponseSchema,
          },
        },
      },
      400: {
        description: 'Guardian invitation token is invalid, expired, or already used',
        content: {
          'application/json': {
            schema: commonSchemas.badRequestHttpErrorSchema,
          },
        },
      },
      401: {
        description:
          'Missing or unverifiable bearer, or a guardian row bound to a different identity',
        content: {
          'application/json': { schema: commonSchemas.unauthorizedHttpErrorSchema },
        },
      },
      403: {
        description: 'The verified address is not the invited guardian address',
        content: {
          'application/json': { schema: commonSchemas.forbiddenHttpErrorSchema },
        },
      },
      404: {
        description: 'Guardian invitation could not be found',
        content: {
          'application/json': {
            schema: commonSchemas.notFoundHttpErrorSchema,
          },
        },
      },
    },
  })

  registry.registerPath({
    method: 'post',
    path: '/api/v1/guardian/revoke',
    tags: ['guardian'],
    summary: 'Revoke guardian consent for a teen account',
    description:
      'Revokes one guardian-to-teen consent link, queues a teen notification, invalidates the teen access state when no active guardian remains, and records an audit entry.',
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: registeredGuardianConsentRevokeInputSchema,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Guardian consent revoked successfully',
        content: {
          'application/json': {
            schema: registeredGuardianConsentRevokeResponseSchema,
          },
        },
      },
      400: {
        description: 'Guardian revoke payload failed validation',
        content: {
          'application/json': {
            schema: commonSchemas.badRequestHttpErrorSchema,
          },
        },
      },
      401: {
        description: 'Authentication headers are missing or invalid',
        content: {
          'application/json': {
            schema: commonSchemas.unauthorizedHttpErrorSchema,
          },
        },
      },
      403: {
        description: 'Authenticated guardian does not match the requested guardianId',
        content: {
          'application/json': {
            schema: commonSchemas.forbiddenHttpErrorSchema,
          },
        },
      },
      404: {
        description: 'Active guardian consent could not be found',
        content: {
          'application/json': {
            schema: commonSchemas.notFoundHttpErrorSchema,
          },
        },
      },
    },
  })
}
