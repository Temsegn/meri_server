import { defineEvent } from '../../../core/queue/event-bus.service'

/** A user's Premium ran out (or a super admin ended it). Notifications tells them. */
export const PremiumEnded = defineEvent<{ userId: string }>('subscriptions.premium-ended')
