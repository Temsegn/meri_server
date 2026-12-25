import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { ObjectStorage } from '../../../core/storage/object-storage.service'
import { assertPushSize, decide, entries, pullPage, SYNC_LIMITS } from '../../../core/sync/sync'
import { SyncService } from '../../../core/sync/sync.service'
import { DELETE_OBJECT_JOB, type DeleteObjectJob, EXPIRE_UPLOAD_JOB, type ExpireUploadJob, FILE_LIMITS, FILES_SCOPE, objectKey } from '../constants/files.constants'
import { FilesErrors } from '../constants/files.errors'
import type { PushChangesDto, StartUploadDto } from '../dto/files.dto'
import { fileView } from '../dto/files.view'
import { UserFileRepository } from '../repositories/user-file.repository'

/**
 * A user's files. The bytes go straight between the phone and storage through short-lived links; the server keeps
 * the list, checks each upload's size before it counts, and syncs names, folders and deletions to the other phones.
 */
@Injectable()
export class FilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: SyncService,
    private readonly jobs: JobQueue,
    private readonly storage: ObjectStorage,
    private readonly files: UserFileRepository,
  ) {}

  /** Reserves room for the file and returns where to PUT it. Asking again for the same unfinished upload gives a fresh link. */
  async startUpload(userId: string, { folder, ...file }: StartUploadDto) {
    const key = objectKey(userId, file.id)
    const upload = this.storage.uploadLink(key, file.type)
    await this.prisma.$transaction(async (tx) => {
      await this.sync.lockUser(tx, FILES_SCOPE, userId)
      const [stored] = await this.files.stored(tx, [file.id])
      if (stored && (stored.userId !== userId || stored.status !== 'uploading' || stored.deletedAt)) throw FilesErrors.idTaken()
      const used = (await this.files.usedBytes(tx, userId)) - (stored?.size ?? 0)
      if (used + file.size > FILE_LIMITS.userBytes) throw FilesErrors.storageFull()
      await this.files.startUpload(tx, userId, { ...file, folder: folder ?? null })
      const runAt = new Date(Date.now() + FILE_LIMITS.uploadHours * 3_600_000)
      await this.jobs.add(EXPIRE_UPLOAD_JOB, { id: file.id, key } satisfies ExpireUploadJob, { tx, runAt })
    })
    return { upload }
  }

  /** The file counts, and reaches the other phones, only once storage holds exactly the bytes promised. */
  async complete(userId: string, id: string) {
    const file = await this.files.own(this.prisma, userId, id)
    if (!file) throw FilesErrors.notFound()
    if (file.status === 'uploading') {
      const key = objectKey(userId, id)
      const size = await this.storage.size(key)
      if (size === null) throw FilesErrors.notUploaded()
      if (size !== file.size) {
        await this.storage.delete(key)
        throw FilesErrors.sizeMismatch()
      }
      await this.files.markReady(this.prisma, userId, id)
    }
    const ready = await this.files.own(this.prisma, userId, id)
    if (!ready) throw FilesErrors.notFound()
    return fileView(ready)
  }

  async downloadLink(userId: string, id: string) {
    const file = await this.files.own(this.prisma, userId, id)
    if (file?.status !== 'ready') throw FilesErrors.notFound()
    return this.storage.downloadLink(objectKey(userId, id), file.name)
  }

  async pull(userId: string, since: number) {
    await this.sync.assertFresh(FILES_SCOPE, since)
    return pullPage(since, { files: entries(await this.files.changedSince(userId, since, SYNC_LIMITS.page + 1), fileView) })
  }

  /** Renames, moves and deletions. Files are only ever added by uploading them. */
  async push(userId: string, { files: changes }: PushChangesDto) {
    assertPushSize(changes)
    if (!changes.length) return
    await this.prisma.$transaction(async (tx) => {
      await this.sync.lockUser(tx, FILES_SCOPE, userId)
      const stored = new Map((await this.files.stored(tx, changes.map((change) => change.id))).map((row) => [row.id, row]))
      for (const change of changes) {
        if (decide(change, stored.get(change.id), userId) !== 'update') continue
        if (change.deleted) await this.delete(tx, userId, change.id, change.updatedAt)
        else await this.files.rename(tx, change.id, { name: change.name, folder: change.folder ?? null, updatedAt: change.updatedAt })
      }
    })
  }

  /** The bytes go in the background, and only if the deletion is saved. */
  private async delete(tx: Db, userId: string, id: string, updatedAt: Date) {
    await this.files.markDeleted(tx, id, updatedAt)
    await this.jobs.add(DELETE_OBJECT_JOB, { key: objectKey(userId, id) } satisfies DeleteObjectJob, { tx })
  }
}
