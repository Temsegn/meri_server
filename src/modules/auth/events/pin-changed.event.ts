import { defineEvent } from '../../../core/queue/event-bus.service'

/** The PIN was reset with an emailed code or changed while signed in. Notifications warn the user, in case it wasn't them. */
export const PinChanged = defineEvent<{ userId: string; how: 'reset' | 'change' }>('auth.pin-changed')
