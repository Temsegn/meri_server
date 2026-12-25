import { HttpStatus } from '@nestjs/common'
import { AppError } from '../../../core/http/app-error'
import { CLAIM_DAYS } from './rewards.constants'

/** Every error the rewards module sends. */
export const RewardsErrors = {
  unknownCode: () => new AppError(HttpStatus.NOT_FOUND, 'INVITE_NOT_FOUND', 'There is no invite with this code. Check it and try again.'),
  ownCode: () => new AppError(HttpStatus.BAD_REQUEST, 'OWN_INVITE', 'This is your own invite code. Share it with friends instead.'),
  alreadyInvited: () => new AppError(HttpStatus.CONFLICT, 'ALREADY_INVITED', 'You’ve already entered an invite code.'),
  tooLate: () => new AppError(HttpStatus.CONFLICT, 'INVITE_TOO_LATE', `Invite codes can be entered within ${CLAIM_DAYS} days of joining, before buying Premium.`),
}
