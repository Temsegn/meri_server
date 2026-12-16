import { Controller, Get } from '@nestjs/common'
import { CurrentUser, type AuthUser } from '../../../common/decorators/auth.decorators'
import { SyncService } from '../../synchronization/sync/sync.service'
import type { Contact } from './contacts.collections'

@Controller('contacts')
export class ContactsController {
  constructor(private readonly sync: SyncService) {}

  /** Contacts A–Z (favourites first), without photos; and birthdays in the next 30 days. */
  @Get()
  async list(@CurrentUser() user: AuthUser) {
    const contacts = (await this.sync.live<Contact>(user.userId, 'contacts')).map(({ data: { photo, ...c } }) => ({ ...c, hasPhoto: !!photo }))
    const nameOf = (c: { firstName: string; lastName?: string }) => `${c.firstName} ${c.lastName ?? ''}`.trim()
    contacts.sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || nameOf(a).localeCompare(nameOf(b)))
    return { items: contacts, upcomingBirthdays: upcomingBirthdays(contacts) }
  }
}

export function upcomingBirthdays<T extends { birthday?: string }>(contacts: T[], today = new Date(), days = 30) {
  const start = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
  return contacts
    .filter((c) => c.birthday)
    .map((c) => {
      const [, m, d] = c.birthday!.split('-').map(Number)
      let next = Date.UTC(today.getUTCFullYear(), m - 1, d)
      if (next < start) next = Date.UTC(today.getUTCFullYear() + 1, m - 1, d)
      return { contact: c, inDays: Math.round((next - start) / 86_400_000) }
    })
    .filter((b) => b.inDays <= days)
    .sort((a, b) => a.inDays - b.inDays)
}
