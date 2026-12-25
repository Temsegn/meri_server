import { defineEvent } from '../../../core/queue/event-bus.service'

/** A withdrawal reached the user's account, or failed and its money is back in the wallet. Notifications tells them. */
export const WithdrawalSettled = defineEvent<{ userId: string; amountSantim: number; paid: boolean }>('wallet.withdrawal-settled')
