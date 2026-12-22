import { HttpStatus, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { AppError } from '../../../core/http/app-error'
import { UserRepository } from '../repositories/user.repository'

/** What other modules may do with users. */
@Injectable()
export class UsersService {
  constructor(private readonly users: UserRepository) {}

  findByPhone(phone: string) {
    return this.users.findByPhone(phone)
  }

  findById(id: string) {
    return this.users.findById(id)
  }

  /** One account per phone number, even when two registrations race. */
  async create(db: Db, data: { phone: string; name: string; pinHash: string }) {
    try {
      return await this.users.create(db, data)
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppError(HttpStatus.CONFLICT, 'PHONE_TAKEN', 'This number already has an account. Sign in instead.')
      }
      throw error
    }
  }

  takePinTry(userId: string, max: number) {
    return this.users.takePinTry(userId, max)
  }

  setPin(db: Db, userId: string, pinHash: string) {
    return this.users.setPin(db, userId, pinHash)
  }

  clearPinTries(userId: string) {
    return this.users.clearPinTries(userId)
  }
}
