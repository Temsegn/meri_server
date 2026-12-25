import { Module } from '@nestjs/common'
import { FilesController } from './controllers/files.controller'
import { FileStorageJobs } from './jobs/file-storage.jobs'
import { UserFileRepository } from './repositories/user-file.repository'
import { FilesService } from './services/files.service'

@Module({ controllers: [FilesController], providers: [UserFileRepository, FilesService, FileStorageJobs] })
export class FilesModule {}
