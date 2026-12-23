import { Module } from '@nestjs/common'
import { SubscriptionsModule } from '../subscriptions/subscriptions.module'
import { UsersModule } from '../users/users.module'
import { PaymentsController } from './controllers/payments.controller'
import { RecheckPaymentsJob } from './jobs/recheck-payments.job'
import { PaymentRepository } from './repositories/payment.repository'
import { PaymentsService } from './services/payments.service'

@Module({
  imports: [UsersModule, SubscriptionsModule],
  controllers: [PaymentsController],
  providers: [PaymentRepository, PaymentsService, RecheckPaymentsJob],
})
export class PaymentsModule {}
