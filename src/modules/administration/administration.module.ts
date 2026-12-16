import { Global, Module } from '@nestjs/common'
import { AuditService } from './audit/audit.service'
import { AdminTeamController } from './users/admin-team.controller'
import { AdminUsersController } from './users/admin-users.controller'

/** Staff tools: users, team and the audit log. AuditService is global so any module can record staff actions. */
@Global()
@Module({
  controllers: [AdminUsersController, AdminTeamController],
  providers: [AuditService],
  exports: [AuditService],
})
export class AdministrationModule {}
