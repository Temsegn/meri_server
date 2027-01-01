import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common'
import { APP_FILTER, APP_GUARD } from '@nestjs/core'
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler'
import { AuditModule } from './audit/audit.module'
import { DatabaseModule } from './database/database.module'
import { HealthController } from './health/health.controller'
import { ErrorFilter } from './http/error.filter'
import { RequestLogMiddleware } from './http/request-log.middleware'
import { MailModule } from './mail/mail.module'
import { MetricsModule } from './metrics/metrics.module'
import { AdmobModule } from './admob/admob.module'
import { ChapaModule } from './chapa/chapa.module'
import { GoogleModule } from './google/google.module'
import { GeminiModule } from './gemini/gemini.module'
import { PushModule } from './push/push.module'
import { SyncModule } from './sync/sync.module'
import { QueueModule } from './queue/queue.module'
import { SecurityModule } from './security/security.module'
import { StorageModule } from './storage/storage.module'

/**
 * What every module stands on: database, security, job queue, mail, file storage, error shape, request log, rate limit, health.
 * The rate limit is per IP and generous, because many phones share one carrier IP. Security limits (codes per number,
 * PIN tries) are kept in the database by the modules that own them, so they hold across servers.
 */
@Module({
  imports: [DatabaseModule, MetricsModule, AuditModule, SecurityModule, QueueModule, MailModule, PushModule, SyncModule, ChapaModule, GoogleModule, GeminiModule, AdmobModule, StorageModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 600 }])],
  controllers: [HealthController],
  providers: [
    { provide: APP_FILTER, useClass: ErrorFilter },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class CoreModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestLogMiddleware).forRoutes('*path')
  }
}
