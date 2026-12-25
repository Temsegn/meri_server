import { z } from 'zod'
import { idSchema } from '../../../common/validation/id'
import { changedAtSchema, changeList, deletionFields } from '../../../core/sync/sync'
import { FILE_LIMITS } from '../constants/files.constants'

const name = z.string().trim().min(1).max(200)
const folder = z.string().trim().min(1).max(60).optional()

export const startUploadSchema = z
  .object({
    id: idSchema,
    name,
    type: z.string().regex(/^[\w.+-]+\/[\w.+-]+$/, 'Use a content type like image/jpeg.').max(100),
    size: z.number().int().min(1).max(FILE_LIMITS.fileBytes, 'Files can be 25 MB at most.'),
    folder,
    createdAt: changedAtSchema,
  })
  .strict()

/** After an upload, the only changes are renaming, moving and deleting. */
const fileChange = z.discriminatedUnion('deleted', [
  z.object({ id: idSchema, ...deletionFields }).strict(),
  z.object({ id: idSchema, deleted: z.literal(false), updatedAt: changedAtSchema, name, folder }).strict(),
])

export const pushChangesSchema = z.object({ files: changeList(fileChange, (change) => change.id, 'file') }).strict()

export type StartUploadDto = z.infer<typeof startUploadSchema>
export type PushChangesDto = z.infer<typeof pushChangesSchema>
