import { HttpStatus } from '@nestjs/common'
import { AppError } from '../../../core/http/app-error'

/** Every error the courses module sends. */
export const CoursesErrors = {
  notFound: () => new AppError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'This course doesn’t exist.'),
  stepNotFound: () => new AppError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'This step isn’t part of the course.'),
  unknownStep: () => new AppError(HttpStatus.BAD_REQUEST, 'UNKNOWN_STEP', 'A step id doesn’t belong to this course. Leave the id out for a new step.'),
}
