export const COURSE_LIMITS = {
  title: 120,
  summary: 500,
  category: 30,
  stepBody: 10_000,
  steps: 50,
  files: 20,
  fileName: 200,
  /** One file: a long video. */
  fileBytes: 500 * 1024 * 1024,
  /** An upload not confirmed by then is abandoned and removed. */
  uploadHours: 24,
} as const

export const DELETE_COURSE_FILE_JOB = 'courses.delete-file'
export const EXPIRE_COURSE_UPLOAD_JOB = 'courses.expire-upload'
/** Payload of both jobs. */
export type CourseFileJob = { id: string; key: string }

/** Where a course file's bytes live in storage. */
export const courseFileKey = (courseId: string, fileId: string) => `courses/${courseId}/${fileId}`
