import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common'
import { APP_FILTER, APP_GUARD } from '@nestjs/core'
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler'
import { DatabaseModule } from './database/database.module'
import { HealthController } from './health/health.controller'
import { ErrorFilter } from './http/error.filter'
import { RequestLogMiddleware } from './http/request-log.middleware'

/**
 * What every request needs: database, error shape, request log, rate limit, health check.
 * The default limit is per IP and generous, because many phones share one carrier IP; routes that need tighter
 * limits (codes, PINs) set their own.
 */
@Module({
  imports: [DatabaseModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 600 }])],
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
