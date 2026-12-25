import { defineEvent } from '../../../core/queue/event-bus.service'

/** Chapa's webhook mentioned a payout. Not proof of anything: the owner of the payout asks Chapa for its outcome. */
export const PayoutReported = defineEvent<{ reference: string }>('payments.payout-reported')
