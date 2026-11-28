import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Put,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common'
import {
  wearLogInputSchema,
  wearLogStatusInputSchema,
  wearLogUndoInputSchema,
} from '@couture/api-client/contracts/http'
import type { z } from 'zod'
import { AllowPendingGuardianTeen } from '../auth/security.decorators.js'
import { RequestAuthGuard } from '../auth/security.guards.js'
import type { AuthenticatedRequest } from '../auth/security.types.js'
import { WardrobeWearLogService } from './wardrobe-wear-log.service.js'

function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body)
  if (!parsed.success) throw new BadRequestException('Invalid wear log payload')
  return parsed.data
}

function requireActor(req: AuthenticatedRequest) {
  if (!req.auth) throw new UnauthorizedException('Missing or invalid bearer token')
  return req.auth
}

@Controller('api/v1/wardrobe/wear-log')
@UseGuards(RequestAuthGuard)
@AllowPendingGuardianTeen()
export class WardrobeWearLogController {
  constructor(
    @Inject(WardrobeWearLogService) private readonly wearLog: WardrobeWearLogService
  ) {}

  @Post('status')
  @HttpCode(HttpStatus.OK)
  status(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.wearLog.status(
      requireActor(req),
      parseBody(wearLogStatusInputSchema, body)
    )
  }

  @Put()
  log(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.wearLog.log(requireActor(req), parseBody(wearLogInputSchema, body))
  }

  @Post('undo')
  @HttpCode(HttpStatus.OK)
  undo(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.wearLog.undo(requireActor(req), parseBody(wearLogUndoInputSchema, body))
  }
}
