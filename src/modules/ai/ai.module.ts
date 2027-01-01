import { Module } from '@nestjs/common'
import { SettingsModule } from '../settings/settings.module'
import { SubscriptionsModule } from '../subscriptions/subscriptions.module'
import { AssistantController } from './controllers/assistant.controller'
import { AiUsageRepository } from './repositories/ai-usage.repository'
import { AiLimitsService } from './services/ai-limits.service'
import { AssistantService } from './services/assistant.service'

@Module({
  imports: [SettingsModule, SubscriptionsModule],
  controllers: [AssistantController],
  providers: [AiUsageRepository, AiLimitsService, AssistantService],
})
export class AiModule {}
