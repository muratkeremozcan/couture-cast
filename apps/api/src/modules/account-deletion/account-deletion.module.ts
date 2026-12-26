import { Module } from '@nestjs/common'
import { PrismaModule } from '../../prisma/prisma.module.js'
import { AuthStateModule } from '../auth/auth-state.module.js'
import { CommerceModule } from '../commerce/commerce.module.js'
import { CommunityModule } from '../community/community.module.js'
import { AccountDeletionController } from './account-deletion.controller.js'
import { AccountDeletionService } from './account-deletion.service.js'
import {
  ACCOUNT_DELETION_REDIS,
  AccountDeletionStatusLimiter,
  createStatusLimiterRedis,
} from './account-deletion-status.limiter.js'

/** Story 8.17. The processor is worker-only and hand-wired in `workers/wardrobe.bootstrap.ts`. */
@Module({
  imports: [PrismaModule, AuthStateModule, CommerceModule, CommunityModule],
  controllers: [AccountDeletionController],
  providers: [
    AccountDeletionService,
    AccountDeletionStatusLimiter,
    { provide: ACCOUNT_DELETION_REDIS, useFactory: createStatusLimiterRedis },
  ],
})
export class AccountDeletionModule {}
