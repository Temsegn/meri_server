import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common'
import { z } from 'zod'
import { AuditService } from '../audit/audit.service'
import { CurrentUser, Staff, type AuthUser } from '../../../common/decorators/auth.decorators'
import { fail, notFound } from '../../../common/utils/errors'
import { ZodPipe } from '../../../common/pipes/zod.pipe'
import { NotificationsService } from '../../communication/notifications/notifications.service'
import { PrismaService } from '../../../core/database/prisma.service'

const usersQuery = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  q: z.string().trim().max(100).optional(),
})
const patchUserBody = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']) })
const notifyBody = z.object({
  audience: z.string().min(1),
  title: z.string().trim().min(2, 'Add a title.').max(120),
  body: z.string().trim().min(2, 'Write a message.').max(2000),
  sendEmail: z.boolean().default(false),
})
const auditQuery = z.object({
  entity: z.string().trim().max(40).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
})

/** Staff tools for Meri accounts: users, messages to users and the audit log. Premium payments are under admin/subscriptions. */
@Staff()
@Controller('admin')
export class AdminUsersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  // ── Users ──
  @Get('users')
  async listUsers(@Query(new ZodPipe(usersQuery)) query: z.infer<typeof usersQuery>) {
    const users = await this.prisma.user.findMany({
      where: {
        role: 'CUSTOMER',
        ...(query.status ? { status: query.status } : {}),
        ...(query.q
          ? { OR: [{ email: { contains: query.q, mode: 'insensitive' } }, { name: { contains: query.q, mode: 'insensitive' } }] }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: { id: true, name: true, email: true, phone: true, role: true, status: true, createdAt: true, _count: { select: { subscriptions: true } } },
    })
    const counts = { ALL: 0, ACTIVE: 0, SUSPENDED: 0 }
    for (const row of await this.prisma.user.groupBy({ by: ['status'], where: { role: 'CUSTOMER' }, _count: { _all: true } })) {
      counts[row.status] = row._count._all
      counts.ALL += row._count._all
    }
    return {
      counts,
      items: users.map(({ _count, ...user }) => ({ ...user, subscriptionCount: _count.subscriptions })),
    }
  }

  @Patch('users/:id')
  async patchUser(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body(new ZodPipe(patchUserBody)) body: z.infer<typeof patchUserBody>) {
    if (id === actor.userId) fail(HttpStatus.BAD_REQUEST, 'SELF', 'You cannot change your own account status.')
    const target = await this.prisma.user.findUnique({ where: { id } })
    if (!target) return notFound('User')
    if (target.role !== 'CUSTOMER') fail(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'Staff accounts are managed under Team.')

    const user = await this.prisma.user.update({ where: { id }, data: { status: body.status } })
    if (body.status === 'SUSPENDED') {
      await this.prisma.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } })
    }
    await this.audit.log(actor.userId, 'user.status', 'User', id, body)
    return { id: user.id, status: user.status }
  }

  // ── Notifications ──
  @Get('notifications')
  async listNotifications(@Query('kind', new ZodPipe(z.enum(['MANUAL', 'SUBSCRIPTION_UPDATE']).optional())) kind?: 'MANUAL' | 'SUBSCRIPTION_UPDATE') {
    const batches = await this.prisma.notificationBatch.findMany({
      where: kind ? { kind } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
    })
    const userIds = [...new Set(batches.map((batch) => batch.audience).filter((audience) => audience !== 'all'))]
    const users = await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } })
    const byId = new Map(users.map((user) => [user.id, user]))
    const counts = await this.prisma.notificationBatch.groupBy({ by: ['kind'], _count: { _all: true } })
    return {
      counts: Object.fromEntries(counts.map((row) => [row.kind, row._count._all])),
      items: batches.map((batch) => ({
        ...batch,
        audienceUser: batch.audience === 'all' ? null : (byId.get(batch.audience) ?? null),
      })),
    }
  }

  @Post('notifications')
  async sendNotification(@CurrentUser() user: AuthUser, @Body(new ZodPipe(notifyBody)) body: z.infer<typeof notifyBody>) {
    if (body.audience !== 'all' && !(await this.prisma.user.findUnique({ where: { id: body.audience } }))) {
      fail(HttpStatus.BAD_REQUEST, 'VALIDATION', 'That user no longer exists.', { audience: 'Choose a user.' })
    }
    const batch = await this.notifications.send({
      kind: 'MANUAL',
      audience: body.audience,
      title: body.title,
      body: body.body,
      createdById: user.userId,
      email: body.sendEmail,
    })
    await this.audit.log(user.userId, 'notification.send', 'NotificationBatch', batch.id, { audience: body.audience })
    return batch
  }

  @HttpCode(204)
  @Delete('notifications/:id')
  async deleteNotification(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.prisma.notificationBatch.delete({ where: { id } })
    await this.audit.log(user.userId, 'notification.delete', 'NotificationBatch', id)
  }

  // ── Audit log ──
  @Get('audit')
  async auditLog(@Query(new ZodPipe(auditQuery)) { entity, page, pageSize }: z.infer<typeof auditQuery>) {
    const where = entity ? { entity } : {}
    const [total, rows] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: pageSize, skip: (page - 1) * pageSize }),
    ])
    const actorIds = [...new Set(rows.map((row) => row.actorId))]
    const userIds = rows.filter((row) => row.entity === 'User').map((row) => row.entityId)
    const [actors, users] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, email: true, role: true } }),
      this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }),
    ])
    const actorById = new Map(actors.map((actor) => [actor.id, actor]))
    const labels = new Map(users.map((user) => [user.id, user.name]))
    const items = rows.map((row) => ({
      id: row.id,
      action: row.action,
      entity: row.entity,
      entityId: row.entityId,
      entityLabel: labels.get(row.entityId) ?? null,
      data: row.data,
      createdAt: row.createdAt,
      actor: actorById.get(row.actorId) ?? null,
    }))
    return { items, total, page, pageSize }
  }
}
