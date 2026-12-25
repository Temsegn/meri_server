import { HttpStatus } from '@nestjs/common'
import { AppError } from '../../../core/http/app-error'

/** Every error the files module sends. */
export const FilesErrors = {
  notFound: () => new AppError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'This file doesn’t exist.'),
  idTaken: () => new AppError(HttpStatus.CONFLICT, 'FILE_EXISTS', 'A file with this id already exists. Use a new id.'),
  storageFull: () => new AppError(HttpStatus.PAYLOAD_TOO_LARGE, 'STORAGE_FULL', 'Your storage is full. Delete some files and try again.'),
  notUploaded: () => new AppError(HttpStatus.CONFLICT, 'NOT_UPLOADED', 'The file hasn’t finished uploading. Upload it again with the link.'),
  sizeMismatch: () => new AppError(HttpStatus.CONFLICT, 'SIZE_MISMATCH', 'The uploaded file isn’t the size you said. Upload it again.'),
}
