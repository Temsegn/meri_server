import { Module } from '@nestjs/common'
import { AdminSettingsController } from './controllers/admin-settings.controller'
import { AppSettingsRepository } from './repositories/app-settings.repository'
import { SettingsService } from './services/settings.service'

@Module({
  controllers: [AdminSettingsController],
  providers: [AppSettingsRepository, SettingsService],
  exports: [SettingsService],
})
export class SettingsModule {}
