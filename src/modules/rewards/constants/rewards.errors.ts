import { HttpStatus } from '@nestjs/common'
import { AppError } from '../../../core/http/app-error'
import { CLAIM_DAYS } from './rewards.constants'

/** Every error the rewards module sends. */
export const RewardsErrors = {
  unknownCode: () => new AppError(HttpStatus.NOT_FOUND, 'INVITE_NOT_FOUND', 'There is no invite with this code. Check it and try again.'),
  ownCode: () => new AppError(HttpStatus.BAD_REQUEST, 'OWN_INVITE', 'This is your own invite code. Share it with friends instead.'),
  alreadyInvited: () => new AppError(HttpStatus.CONFLICT, 'ALREADY_INVITED', 'You’ve already entered an invite code.'),
  tooLate: () => new AppError(HttpStatus.CONFLICT, 'INVITE_TOO_LATE', `Invite codes can be entered within ${CLAIM_DAYS} days of joining, before buying Premium.`),
  invitesOff: () => new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'INVITES_UNAVAILABLE', 'Inviting friends isn’t available right now. Try again later.'),
  badAdSignature: () => new AppError(HttpStatus.FORBIDDEN, 'BAD_SIGNATURE', 'This reward isn’t signed by AdMob.'),
  youtubeUnavailable: () => new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'YOUTUBE_UNAVAILABLE', 'Earning with YouTube isn’t available yet. Try again later.'),
  unknownChannel: () => new AppError(HttpStatus.NOT_FOUND, 'CHANNEL_NOT_FOUND', 'This channel isn’t on the list any more. Refresh and try again.'),
  badLink: () => new AppError(HttpStatus.BAD_REQUEST, 'VALIDATION', 'Write a handle like @meri-app, or the full YouTube link.', { link: 'Write a handle like @meri-app, or the full YouTube link.' }),
  noSuchChannel: () => new AppError(HttpStatus.NOT_FOUND, 'CHANNEL_NOT_FOUND', 'YouTube has no such channel. Check the handle or link.', { link: 'YouTube has no such channel.' }),
  lookupFailed: () =>
    new AppError(HttpStatus.BAD_GATEWAY, 'YOUTUBE_UNREACHABLE', 'YouTube didn’t answer. Try again, or paste the channel id, which starts with UC.', { link: 'YouTube didn’t answer. Try again, or paste the channel id, which starts with UC.' }),
  channelExists: (name: string) => new AppError(HttpStatus.CONFLICT, 'CHANNEL_EXISTS', `This channel is already on the list as ${name}.`, { link: `Already on the list as ${name}.` }),
  youtubeRewarded: () => new AppError(HttpStatus.CONFLICT, 'YOUTUBE_ALREADY_REWARDED', 'You’ve already earned the reward for this channel.'),
}
