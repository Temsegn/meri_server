import { Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { ObjectStorage } from '../../../core/storage/object-storage.service'
import { SyncService } from '../../../core/sync/sync.service'
import { DELETE_OBJECT_JOB, type DeleteObjectJob, EXPIRE_UPLOAD_JOB, type ExpireUploadJob, FILES_SCOPE } from '../constants/files.constants'
import { UserFileRepository } from '../repositories/user-file.repository'

const DAY_MS = 86_400_000

/** Keeps storage in step with the list: deleted files' bytes go, unfinished uploads expire, old tombstones are pruned. */
@Injectable()
export class FileStorageJobs implements OnModuleInit {
  private readonly logger = new Logger(FileStorageJobs.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobQueue,
    private readonly sync: SyncService,
    private readonly storage: ObjectStorage,
    private readonly files: UserFileRepository,
  ) {}

  onModuleInit() {
    this.jobs.handle<DeleteObjectJob>(DELETE_OBJECT_JOB, ({ key }) => this.storage.delete(key), { maxAttempts: 12 })
    this.jobs.handle<ExpireUploadJob>(EXPIRE_UPLOAD_JOB, (job) => this.expireUpload(job), { maxAttempts: 12 })
    this.jobs.every('files.prune-deleted', DAY_MS, () => this.pruneDeleted())
  }

  /** Runs a day after an upload starts; a confirmed or deleted file is left alone. */
  async expireUpload({ id, key }: ExpireUploadJob) {
    if (await this.files.removeUnfinished(this.prisma, id)) await this.storage.delete(key)
  }

  async pruneDeleted() {
    const top = await this.sync.pruneDeleted(FILES_SCOPE, [(tx, before) => this.files.prune(tx, before)])
    if (top !== null) this.logger.log(`Removed deleted files up to revision ${top}.`)
  }
}
