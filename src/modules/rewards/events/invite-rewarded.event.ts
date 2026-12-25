import { defineEvent } from '../../../core/queue/event-bus.service'

/** Someone the user invited bought Premium, and the reward is in the user's wallet. Notifications tells them. */
export const InviteRewarded = defineEvent<{ userId: string; amountSantim: number }>('rewards.invite-rewarded')
