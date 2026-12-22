import { defineEvent } from '../../../core/queue/event-bus.service'

/** A super admin suspended the account. The auth module ends every session. */
export const AccountSuspended = defineEvent<{ userId: string }>('users.account-suspended')
