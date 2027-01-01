import { Controller, Get, Patch } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { type AccessUser, CurrentUser, SuperAdmin } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { type UpdateSettingsDto, updateSettingsSchema } from '../dto/settings.dto'
import { SettingsService } from '../services/settings.service'

/** Super admins: Premium prices, earning rewards, ad points and limits, AI limits, and what is on or off. Every change is audited. */
@ApiTags('Admin: Settings')
@ApiBearerAuth()
@SuperAdmin()
@Controller('admin/settings')
export class AdminSettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  get() {
    return this.settings.current()
  }

  @Patch()
  update(@CurrentUser() admin: AccessUser, @ZodBody(updateSettingsSchema) body: UpdateSettingsDto) {
    return this.settings.update(admin, body)
  }
}
