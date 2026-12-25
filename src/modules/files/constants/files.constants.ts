/** The sync scope of this module: its lock and its deleted-records watermark. */
export const FILES_SCOPE = 'files'

export const FILE_LIMITS = {
  /** One file. */
  fileBytes: 25 * 1024 * 1024,
  /** Everything one user keeps, uploads in progress included, so storage costs stay bounded. */
  userBytes: 2 * 1024 * 1024 * 1024,
  /** An upload not confirmed by then is abandoned and removed. */
  uploadHours: 24,
} as const

export const DELETE_OBJECT_JOB = 'files.delete-object'
export const EXPIRE_UPLOAD_JOB = 'files.expire-upload'

/** Payloads of the jobs above. */
export type DeleteObjectJob = { key: string }
export type ExpireUploadJob = { id: string; key: string }

/** Where a file's bytes live in storage. */
export const objectKey = (userId: string, fileId: string) => `users/${userId}/${fileId}`
