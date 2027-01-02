/** What admins do, by area. Looking at data is audited too, but only changes are shown as activity. */
export const AREAS = {
  push: ['messages.send'],
  users: ['users.suspend', 'users.reactivate', 'feedback.reply', 'feedback.done', 'feedback.reopen'],
  premium: ['premium.grant', 'premium.end'],
  money: ['withdrawals.resolve', 'wallet.transfer'],
  settings: ['settings.update', 'plans.create', 'plans.update', 'plans.delete'],
  team: ['team.invite', 'team.reset', 'team.cancel-invite', 'team.join', 'team.remove', 'team.password'],
  content: ['courses.create', 'courses.update', 'courses.delete', 'courses.add-file', 'courses.remove-file', 'rewards.youtube-channel', 'rewards.youtube-order'],
} as const

export type Area = keyof typeof AREAS
export const AREA_NAMES = Object.keys(AREAS) as [Area, ...Area[]]
export const ACTIVITY: string[] = Object.values(AREAS).flat()
export const areaOf = (action: string) => AREA_NAMES.find((area) => (AREAS[area] as readonly string[]).includes(action)) ?? null
