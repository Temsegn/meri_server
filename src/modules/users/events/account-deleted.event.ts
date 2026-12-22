import { defineEvent } from '../../../core/queue/event-bus.service'

/** The user deleted their account (it can be restored). The auth module ends every session. */
export const AccountDeleted = defineEvent<{ userId: string }>('users.account-deleted')
