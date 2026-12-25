import { defineEvent } from '../../../core/queue/event-bus.service'

/** A user paid for Premium and Chapa confirmed it. Published once per payment. */
export const PremiumPurchased = defineEvent<{ userId: string; paymentId: string }>('payments.premium-purchased')
