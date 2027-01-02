import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import type { AddCourseFileDto } from '../dto/courses.dto'

export const fileFields = { id: true, name: true, type: true, size: true } as const

/** The only code that touches the CourseFile table. */
@Injectable()
export class CourseFileRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Uploads in progress included, so a course never holds too many. */
  count(db: Db, courseId: string) {
    return db.courseFile.count({ where: { courseId } })
  }

  create(db: Db, courseId: string, file: AddCourseFileDto) {
    return db.courseFile.create({ data: { courseId, ...file }, select: fileFields })
  }

  find(courseId: string, id: string, where: { ready?: true; course?: { published: true } } = {}) {
    return this.prisma.courseFile.findFirst({ where: { id, courseId, ...where }, select: fileFields })
  }

  async markReady(id: string) {
    await this.prisma.courseFile.updateMany({ where: { id }, data: { ready: true } })
  }

  ids(db: Db, courseId: string) {
    return db.courseFile.findMany({ where: { courseId }, select: { id: true } }).then((files) => files.map((file) => file.id))
  }

  /** Returns whether it existed. */
  async delete(db: Db, courseId: string, id: string) {
    const { count } = await db.courseFile.deleteMany({ where: { id, courseId } })
    return count === 1
  }

  /** Only if its upload was never confirmed. */
  async deleteUnfinished(id: string) {
    const { count } = await this.prisma.courseFile.deleteMany({ where: { id, ready: false } })
    return count === 1
  }
}
