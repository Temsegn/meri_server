import { Injectable } from '@nestjs/common'
import type { AccessUser } from '../../../core/access/access'
import { AuditService } from '../../../core/audit/audit.service'
import { AuditRepository } from '../repositories/audit.repository'
import { PeopleRepository } from '../repositories/people.repository'
import { ActivityService } from './activity.service'

/** The super admins, who is invited, and how active each is. */
@Injectable()
export class TeamService {
  constructor(
    private readonly people: PeopleRepository,
    private readonly log: AuditRepository,
    private readonly activity: ActivityService,
    private readonly audit: AuditService,
  ) {}

  async list(admin: AccessUser) {
    const admins = await this.people.admins()
    const [invites, done] = await Promise.all([this.people.invites(admins.map((one) => one.email)), this.log.byActor()])
    await this.audit.record({ actorId: admin.userId, action: 'team.list' })
    const last = new Map((await this.activity.named([...done.values()].flatMap((one) => one.last ?? []))).map((row) => [row.actorId, row]))
    return {
      items: [
        ...admins.map((one) => ({ ...one, status: 'active' as const, actions: done.get(one.id)?.actions ?? 0, last: last.get(one.id) ?? null })),
        ...invites.map(({ invitedById: _by, ...one }) => ({ ...one, status: 'invited' as const, actions: 0, last: null })),
      ],
    }
  }

  async invited() {
    const admins = await this.people.admins()
    return (await this.people.invites(admins.map((one) => one.email))).length
  }
}
