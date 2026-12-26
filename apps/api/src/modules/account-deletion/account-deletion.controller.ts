// Story 8.17 owner: the HTTP edge of member account deletion.
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common'
import type { Request } from 'express'
import { accountDeletionInputSchema } from '../../contracts/http.js'
import { getClientIp } from '../../controllers/client-ip.js'
import { parseBearerToken } from '../auth/security.guards.js'
import { AccountDeletionService } from './account-deletion.service.js'
import { AccountDeletionStatusLimiter } from './account-deletion-status.limiter.js'

/**
 * These routes take the raw bearer instead of `RequestAuthGuard`: the guard applies the teen
 * consent lock and knows nothing of an identity whose deletion is already open, and every owner
 * may delete their account.
 */
function requireBearer(authorization: string | string[] | undefined) {
  const token = parseBearerToken(authorization)
  if (!token) throw new UnauthorizedException('Missing bearer token')
  return token
}

function parseReference(body: unknown): string {
  const parsed = accountDeletionInputSchema.safeParse(body)
  if (!parsed.success) throw new BadRequestException('A UUID reference is required.')
  return parsed.data.reference
}

@Controller('/api/v1/account/deletion')
export class AccountDeletionController {
  constructor(
    @Inject(AccountDeletionService) private readonly deletions: AccountDeletionService,
    @Inject(AccountDeletionStatusLimiter)
    private readonly limiter: AccountDeletionStatusLimiter
  ) {}

  @Get()
  getNotice(@Headers('authorization') authorization?: string | string[]) {
    return this.deletions.getNotice(requireBearer(authorization))
  }

  @Post()
  @HttpCode(200)
  requestDeletion(
    @Headers('authorization') authorization: string | string[] | undefined,
    @Body() body: unknown
  ) {
    const token = requireBearer(authorization)
    return this.deletions.requestDeletion(token, parseReference(body))
  }

  @Post('status')
  @HttpCode(200)
  async getStatus(@Req() request: Request, @Body() body: unknown) {
    const reference = parseReference(body)
    await this.limiter.countRead(getClientIp(request))
    return this.deletions.getStatus(reference)
  }
}
