import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  Headers,
  Inject,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common'
import type { Request } from 'express'
import {
  guardianConsentRevokeInputSchema,
  guardianInvitationAcceptInputSchema,
  guardianInvitationInputSchema,
} from '../../contracts/http'
import { AuthContext, Roles } from '../auth/security.decorators'
import { parseBearerToken, RequestAuthGuard, RolesGuard } from '../auth/security.guards'
import { AccessTokenIdentityService } from '../auth/access-token-identity.service'
import type { RequestAuthContext } from '../auth/security.types'
import { getClientIp } from '../../controllers/client-ip'
import { GuardianService } from './guardian.service'
import { GuardianConsentPolicyGuard } from '../auth/guardian-consent-policy'

function requireBearer(authorization: string | string[] | undefined) {
  const token = parseBearerToken(authorization)
  if (!token) throw new UnauthorizedException('Missing bearer token')
  return token
}

@Controller('/api/v1/guardian')
@UseGuards(GuardianConsentPolicyGuard)
export class GuardianController {
  constructor(
    @Inject(GuardianService) private readonly guardianService: GuardianService,
    @Inject(AccessTokenIdentityService)
    private readonly identityService: AccessTokenIdentityService
  ) {}

  /**
   * Story 8.1 AC7: only the teen the invitation belongs to may create it and receive its link.
   * A pending teen is refused by the guardian lock everywhere else, so the bearer is resolved
   * here and compared with teenId instead of going through RequestAuthGuard.
   */
  @Post('invitations')
  async inviteGuardian(
    @Headers('authorization') authorization: string | string[] | undefined,
    @Body() payload: unknown
  ) {
    const token = requireBearer(authorization)
    const parsed = guardianInvitationInputSchema.safeParse(payload)
    if (!parsed.success) {
      throw new BadRequestException('Invalid guardian invitation payload')
    }
    const caller = await this.identityService.resolveIdentity(token)
    if (caller.userId !== parsed.data.teenId)
      throw new ForbiddenException('Only the teen can invite their guardian')

    return this.guardianService.inviteGuardian(
      parsed.data.teenId,
      parsed.data.guardianEmail,
      parsed.data.consentLevel
    )
  }

  @Post('accept')
  @HttpCode(200)
  async acceptInvitation(
    @Headers('authorization') authorization: string | string[] | undefined,
    @Body() payload: unknown,
    @Req() request: Request
  ) {
    // Story 8.1 AC7: the guardian proves the invited address with a verified session first.
    const accessToken = requireBearer(authorization)
    const parsed = guardianInvitationAcceptInputSchema.safeParse(payload)
    if (!parsed.success) {
      throw new BadRequestException('Invalid guardian invitation accept payload')
    }
    const identity = await this.identityService.readVerifiedSupabaseIdentity(accessToken)

    return this.guardianService.acceptInvitation(
      parsed.data.token,
      { identity, accessToken },
      getClientIp(request)
    )
  }

  @Post('revoke')
  @HttpCode(200)
  @UseGuards(RequestAuthGuard, RolesGuard)
  @Roles('guardian', 'admin')
  revokeConsent(
    @AuthContext() auth: RequestAuthContext,
    @Body() payload: unknown,
    @Req() request: Request
  ) {
    const parsed = guardianConsentRevokeInputSchema.safeParse(payload)
    if (!parsed.success) {
      throw new BadRequestException('Invalid guardian consent revoke payload')
    }

    if (auth.role !== 'admin' && auth.userId !== parsed.data.guardianId) {
      throw new ForbiddenException('Authenticated guardian does not match guardianId')
    }

    return this.guardianService.revokeConsent(
      parsed.data.guardianId,
      parsed.data.teenId,
      getClientIp(request)
    )
  }
}
