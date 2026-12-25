import { Module } from '@nestjs/common'
import { AdminCoursesController } from './controllers/admin-courses.controller'
import { CoursesController } from './controllers/courses.controller'
import { CourseRepository } from './repositories/course.repository'
import { CourseProgressRepository } from './repositories/course-progress.repository'
import { AdminCoursesService } from './services/admin-courses.service'
import { CoursesService } from './services/courses.service'

@Module({
  controllers: [CoursesController, AdminCoursesController],
  providers: [CourseRepository, CourseProgressRepository, CoursesService, AdminCoursesService],
})
export class CoursesModule {}
