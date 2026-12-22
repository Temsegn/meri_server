import { HttpStatus, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { AppError } from '../../../core/http/app-error'
import { UserRepository } from '../repositories/user.repository'

/** One account per phone number and per email, even when two requests race. */
async function unique<T>(write: Promise<T>) {
  try {
    return await write
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const fields = (error.meta?.target as string[] | undefined) ?? []
      if (fields.includes('email')) throw new AppError(HttpStatus.CONFLICT, 'EMAIL_TAKEN', 'This email already belongs to an account.')
      throw new AppError(HttpStatus.CONFLICT, 'PHONE_TAKEN', 'This number already has an account. Sign in instead.')
    }
    throw error
  }
}

/** What other modules may do with users. */
@Injectable()
export class UsersService {
  constructor(private readonly users: UserRepository) {}

  /** For the auth module only: includes the PIN and password hashes and the try count. */
  findCredentials(where: { id: string } | { phone: string } | { email: string }) {
    return this.users.findCredentials(where)
  }

  create(db: Db, data: { phone: string; name: string; pinHash: string }) {
    return unique(this.users.create(db, data))
  }

  createAdmin(db: Db, data: { email: string; phone: string; name: string; passwordHash: string }) {
    return unique(this.users.createAdmin(db, data))
  }

  resetAdmin(db: Db, id: string, data: { phone: string; name: string; passwordHash: string }) {
    return unique(this.users.resetAdmin(db, id, data))
  }

  takeSignInTry(userId: string, max: number) {
    return this.users.takeSignInTry(userId, max)
  }

  clearSignInTries(userId: string) {
    return this.users.clearSignInTries(userId)
  }

  setCredential(db: Db, userId: string, credential: { pinHash: string } | { passwordHash: string }) {
    return this.users.setCredential(db, userId, credential)
  }
}
