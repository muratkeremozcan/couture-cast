import { Global, Module } from '@nestjs/common'
import { PrismaModule } from '../../prisma/prisma.module'
import { AccessTokenIdentityService } from './access-token-identity.service.js'
import { GuardianConsentStateService } from './guardian-consent-state.service'
import { UserSessionService } from './user-session.service'
import { SUPABASE_AUTH_ADMIN, SupabaseAuthAdmin } from './supabase-auth-admin'

@Global()
@Module({
  imports: [PrismaModule],
  providers: [
    AccessTokenIdentityService,
    GuardianConsentStateService,
    UserSessionService,
    { provide: SUPABASE_AUTH_ADMIN, useClass: SupabaseAuthAdmin },
  ],
  exports: [
    AccessTokenIdentityService,
    GuardianConsentStateService,
    UserSessionService,
    SUPABASE_AUTH_ADMIN,
  ],
})
export class AuthStateModule {}
