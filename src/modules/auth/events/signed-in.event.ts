import { defineEvent } from '../../../core/queue/event-bus.service'

/** A user signed in on a device (not sent for registration). Notifications turn it into a security alert. */
export const SignedIn = defineEvent<{ userId: string; sessionId: string; device: string }>('auth.signed-in')
