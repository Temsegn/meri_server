import { Injectable } from '@nestjs/common'
import type { AccessUser } from '../../../core/access/access'
import { AuditService } from '../../../core/audit/audit.service'
import type { Db } from '../../../core/database/db'
import { lock } from '../../../core/database/locks'
import { PrismaService } from '../../../core/database/prisma.service'
import { AdminMessagesService } from '../../notifications/services/admin-messages.service'
import { UsersService } from '../../users/services/users.service'
import { FEEDBACK_PER_DAY, FeedbackErrors } from '../constants/feedback.errors'
import type { ListFeedbackQuery, SendFeedbackDto } from '../dto/feedback.dto'
import { FeedbackRepository } from '../repositories/feedback.repository'

const PAGE_SIZE = 50
const DAY_MS = 86_400_000

/** What users write to the Meri team, and the team's answers. Every answer and change is audited. */
@Injectable()
export class FeedbackService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly feedback: FeedbackRepository,
    private readonly messages: AdminMessagesService,
    private readonly users: UsersService,
    private readonly audit: AuditService,
  ) {}

  send(userId: string, data: SendFeedbackDto) {
    return this.prisma.$transaction(async (tx) => {
      await lock(tx, `feedback:${userId}`)
      if ((await this.feedback.countSince(tx, userId, new Date(Date.now() - DAY_MS))) >= FEEDBACK_PER_DAY) throw FeedbackErrors.tooMany()
      return this.feedback.create(tx, { userId, ...data })
    })
  }

  async list({ status, kind, cursor }: ListFeedbackQuery) {
    const [rows, counts] = await Promise.all([this.feedback.list({ done: status && status === 'done', kind }, cursor, PAGE_SIZE + 1), this.feedback.counts()])
    const page = rows.slice(0, PAGE_SIZE)
    const names = await this.users.names(page.map((row) => row.userId))
    return {
      items: page.map(({ doneAt, ...row }) => ({ ...row, done: Boolean(doneAt), userName: names.get(row.userId) ?? null })),
      nextCursor: rows.length > PAGE_SIZE ? page[page.length - 1].id : null,
      counts,
    }
  }

  /** The user gets the answer as a message inside Meri, and the feedback is done. */
  reply(admin: AccessUser, id: string, message: string) {
    return this.change(admin, id, 'feedback.reply', async (tx, userId) => {
      await this.messages.queue(tx, admin, { title: 'Reply to your feedback', body: message, kind: 'app', userIds: [userId] })
      return { doneAt: new Date(), reply: message }
    })
  }

  setDone(admin: AccessUser, id: string, done: boolean) {
    return this.change(admin, id, done ? 'feedback.done' : 'feedback.reopen', async () => ({ doneAt: done ? new Date() : null }))
  }

  private async change(admin: AccessUser, id: string, action: string, work: (tx: Db, userId: string) => Promise<{ doneAt: Date | null; reply?: string }>) {
    await this.prisma.$transaction(async (tx) => {
      const found = await this.feedback.find(tx, id)
      if (!found) throw FeedbackErrors.notFound()
      const changes = await work(tx, found.userId)
      await this.feedback.update(tx, id, changes)
      await this.audit.record({ actorId: admin.userId, action, targetId: found.userId, detail: { feedbackId: id, text: (changes.reply ?? found.text).slice(0, 200) } }, tx)
    })
  }
}
