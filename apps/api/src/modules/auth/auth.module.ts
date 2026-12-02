import { Module } from '@nestjs/common'
import { AnalyticsModule } from '../../analytics/analytics.module'
import { PrismaModule } from '../../prisma/prisma.module'
import { AuthStateModule } from './auth-state.module'
import { AuthController } from './auth.controller'
import { AuthService } from './auth.service'
import { RequestAuthGuard, RolesGuard } from './security.guards'
import { TelemetryModule } from '../telemetry/telemetry.module'

@Module({
  imports: [AnalyticsModule, PrismaModule, AuthStateModule, TelemetryModule],
  controllers: [AuthController],
  // SUPABASE_AUTH_ADMIN comes from the global AuthStateModule (Story 8.1: the sign-in claim
  // needs it too).
  providers: [AuthService, RequestAuthGuard, RolesGuard],
})
export class AuthModule {}
