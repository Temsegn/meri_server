import { Injectable, type OnModuleInit } from '@nestjs/common'
import type { NotificationType } from '@prisma/client'
import { SessionValidator } from '../../../core/access/access'
import { PushService } from '../../../core/push/push.service'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { DeviceTokenRepository } from '../repositories/device-token.repository'

export const PUSH_JOB = 'notifications.push'
export type PushJob = { sessionId: string; notificationId: string; type: NotificationType; title: string; body: string }

/**
 * Sends one notification to one signed-in device, in the background with retries. A device whose sign-in has ended,
 * or whose token the push service no longer knows, is forgotten instead.
 */
@Injectable()
export class PushDeliveryJob implements OnModuleInit {
  constructor(
    private readonly jobs: JobQueue,
    private readonly devices: DeviceTokenRepository,
    private readonly sessions: SessionValidator,
    private readonly push: PushService,
  ) {}

  onModuleInit() {
    this.jobs.handle<PushJob>(PUSH_JOB, (job) => this.deliver(job), { maxAttempts: 5 })
  }

  private async deliver(job: PushJob) {
    const device = await this.devices.find(job.sessionId)
    if (!device) return
    if (!(await this.sessions.check(device.sessionId, device.userId))) return this.devices.forget(device.sessionId, device.token)
    const result = await this.push.deliver(device.token, {
      title: job.title,
      body: job.body,
      data: { notificationId: job.notificationId, type: job.type },
    })
    if (result === 'token-gone') await this.devices.forget(device.sessionId, device.token)
  }
}
