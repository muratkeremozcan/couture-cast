import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  UseGuards,
} from '@nestjs/common'
import {
  closetImportConfirmInputSchema,
  closetImportConfirmResponseSchema,
  closetImportReviewInputSchema,
  closetImportReviewResponseSchema,
  closetImportSourcesResponseSchema,
} from '@couture/api-client/contracts/http'
import { AuthContext } from '../auth/security.decorators'
import { RequestAuthGuard } from '../auth/security.guards'
import type { RequestAuthContext } from '../auth/security.types'
import { ClosetImportService } from './closet-import.service'
import { WardrobeUploadGuard } from './wardrobe.guard'

@Controller('/api/v1/wardrobe/imports')
@UseGuards(RequestAuthGuard)
export class ClosetImportController {
  constructor(
    @Inject(ClosetImportService) private readonly imports: ClosetImportService
  ) {}

  @Get('sources')
  async sources(@AuthContext() auth: RequestAuthContext) {
    return closetImportSourcesResponseSchema.parse(await this.imports.sources(auth))
  }

  @Post('review')
  @HttpCode(200)
  @UseGuards(WardrobeUploadGuard)
  async review(@AuthContext() auth: RequestAuthContext, @Body() payload: unknown) {
    this.imports.assertOpen()
    const parsed = closetImportReviewInputSchema.safeParse(payload)
    if (!parsed.success) throw new BadRequestException('IMPORT_INVALID')
    return closetImportReviewResponseSchema.parse(
      await this.imports.review(auth.userId, parsed.data.sourceId)
    )
  }

  @Post('confirm')
  @HttpCode(200)
  @UseGuards(WardrobeUploadGuard)
  async confirm(@AuthContext() auth: RequestAuthContext, @Body() payload: unknown) {
    this.imports.assertOpen()
    const parsed = closetImportConfirmInputSchema.safeParse(payload)
    if (!parsed.success) throw new BadRequestException('IMPORT_INVALID')
    return closetImportConfirmResponseSchema.parse(
      await this.imports.confirm(auth, parsed.data)
    )
  }
}
