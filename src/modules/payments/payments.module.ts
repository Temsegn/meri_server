import { Module } from '@nestjs/common'
import { SubscriptionsModule } from '../subscriptions/subscriptions.module'
import { UsersModule } from '../users/users.module'
import { WalletModule } from '../wallet/wallet.module'
import { AdminPaymentsController } from './controllers/admin-payments.controller'
import { PaymentsController } from './controllers/payments.controller'
import { RecheckPaymentsJob } from './jobs/recheck-payments.job'
import { PaymentRepository } from './repositories/payment.repository'
import { AdminPaymentsService } from './services/admin-payments.service'
import { PaymentsService } from './services/payments.service'

@Module({
  imports: [UsersModule, SubscriptionsModule, WalletModule],
  controllers: [PaymentsController, AdminPaymentsController],
  providers: [PaymentRepository, PaymentsService, AdminPaymentsService, RecheckPaymentsJob],
})
export class PaymentsModule {}
