import { Global, Module } from '@nestjs/common'
import { PrismaService } from './database/prisma.service'
import { StorageService } from './storage/storage.service'
import { MailService } from './mail/mail.service'

/** Infrastructure shared by every module: database, object storage and email. No business rules here. */
@Global()
@Module({
  providers: [PrismaService, StorageService, MailService],
  exports: [PrismaService, StorageService, MailService],
})
export class CoreModule {}
