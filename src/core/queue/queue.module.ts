import { Global, Module } from '@nestjs/common'
import { EventBus } from './event-bus.service'
import { JobQueue } from './job-queue.service'

@Global()
@Module({ providers: [JobQueue, EventBus], exports: [JobQueue, EventBus] })
export class QueueModule {}
