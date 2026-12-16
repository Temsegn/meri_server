import { Module } from '@nestjs/common'
import { APP_FILTER, APP_GUARD } from '@nestjs/core'
import { ThrottlerModule } from '@nestjs/throttler'
import { CoreModule } from './core/core.module'
import { HttpExceptionFilter } from './common/filters/http-exception.filter'
import { UserThrottlerGuard } from './common/guards/user-throttler.guard'
import { HealthController } from './health/health.controller'
import { AuthModule } from './modules/identity/auth/auth.module'
import { AuthGuard } from './modules/identity/auth/auth.guard'
import { SynchronizationModule } from './modules/synchronization/synchronization.module'
import { AssistantModule } from './modules/assistant/assistant.module'
import { ProductivityModule } from './modules/productivity/productivity.module'
import { PersonalModule } from './modules/personal/personal.module'
import { StorageModule } from './modules/storage/storage.module'
import { FinanceModule } from './modules/finance/finance.module'
import { CommunicationModule } from './modules/communication/communication.module'
import { AdministrationModule } from './modules/administration/administration.module'

/**
 * The Meri API, a modular monolith. core/ is infrastructure; each folder in modules/ is one business area
 * and talks to the others only through the services it exports.
 */
@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    CoreModule,
    AuthModule,
    SynchronizationModule,
    AssistantModule,
    ProductivityModule,
    PersonalModule,
    StorageModule,
    FinanceModule,
    CommunicationModule,
    AdministrationModule,
  ],
  controllers: [HealthController],
  providers: [
    // Auth runs first so the throttler can count per user (see UserThrottlerGuard).
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: UserThrottlerGuard },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
  ],
})
export class AppModule {}
