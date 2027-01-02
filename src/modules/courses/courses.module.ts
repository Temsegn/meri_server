import { Module } from '@nestjs/common'
import { AdminCoursesController } from './controllers/admin-courses.controller'
import { CoursesController } from './controllers/courses.controller'
import { CourseFileJobs } from './jobs/course-file.jobs'
import { CourseFileRepository } from './repositories/course-file.repository'
import { CourseRepository } from './repositories/course.repository'
import { CourseProgressRepository } from './repositories/course-progress.repository'
import { AdminCoursesService } from './services/admin-courses.service'
import { CourseFilesService } from './services/course-files.service'
import { CoursesService } from './services/courses.service'

@Module({
  controllers: [CoursesController, AdminCoursesController],
  providers: [CourseRepository, CourseProgressRepository, CourseFileRepository, CoursesService, AdminCoursesService, CourseFilesService, CourseFileJobs],
})
export class CoursesModule {}
