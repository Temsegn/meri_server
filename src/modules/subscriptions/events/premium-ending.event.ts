import { defineEvent } from '../../../core/queue/event-bus.service'

/** A user's Premium ends within a few days and nothing follows it yet. Notifications reminds them to renew. */
export const PremiumEnding = defineEvent<{ userId: string; daysLeft: number }>('subscriptions.premium-ending')
