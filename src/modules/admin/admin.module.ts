import { Module } from '@nestjs/common'
import { OverviewController } from './controllers/overview.controller'
import { OverviewRepository } from './repositories/overview.repository'
import { OverviewService } from './services/overview.service'

@Module({ controllers: [OverviewController], providers: [OverviewRepository, OverviewService] })
export class AdminModule {}
