import { Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { type AccessUser, CurrentUser, SuperAdmin } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { planIdSchema, type SavePlanDto, savePlanSchema } from '../dto/plans.dto'
import { AdminPlansService } from '../services/admin-plans.service'

/** Super admins: the Premium plans users can buy. Every change is audited. */
@ApiTags('Admin: Plans')
@ApiBearerAuth()
@SuperAdmin()
@Controller('admin/plans')
export class AdminPlansController {
  constructor(private readonly plans: AdminPlansService) {}

  @Get()
  list() {
    return this.plans.list()
  }

  @Post()
  create(@CurrentUser() admin: AccessUser, @ZodBody(savePlanSchema) body: SavePlanDto) {
    return this.plans.create(admin, body)
  }

  @Put(':id')
  update(@CurrentUser() admin: AccessUser, @Param('id', new ZodPipe(planIdSchema)) id: string, @ZodBody(savePlanSchema) body: SavePlanDto) {
    return this.plans.update(admin, id, body)
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  delete(@CurrentUser() admin: AccessUser, @Param('id', new ZodPipe(planIdSchema)) id: string) {
    return this.plans.delete(admin, id)
  }
}
