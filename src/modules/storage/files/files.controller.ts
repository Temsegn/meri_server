import { Controller, Get, HttpStatus, Param, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import type { Response } from 'express'
import { memoryStorage } from 'multer'
import { randomUUID } from 'node:crypto'
import { CurrentUser, isStaff, type AuthUser } from '../../../common/decorators/auth.decorators'
import { fail, notFound } from '../../../common/utils/errors'
import { PrismaService } from '../../../core/database/prisma.service'
import { StorageService } from '../../../core/storage/storage.service'

const MAX_RECEIPT_BYTES = 8 * 1024 * 1024

/** Detect the real file type from its first bytes — never trust the client's content type. */
export function sniffReceipt(buffer: Buffer): { mime: string; ext: string } | null {
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { mime: 'image/jpeg', ext: 'jpg' }
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' }
  if (buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') return { mime: 'image/webp', ext: 'webp' }
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' }
  return null
}

/** Payment receipts for Meri Premium, stored in object storage (Cloudflare R2). */
@Controller('files')
export class FilesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  @Post('receipts')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_RECEIPT_BYTES, files: 1 } }))
  async uploadReceipt(@CurrentUser() user: AuthUser, @UploadedFile() file?: Express.Multer.File) {
    if (!file) fail(HttpStatus.BAD_REQUEST, 'VALIDATION', 'Choose a receipt file.', { file: 'Choose a file.' })
    const type = sniffReceipt(file!.buffer)
    if (!type) fail(HttpStatus.BAD_REQUEST, 'VALIDATION', 'Receipts must be a JPG, PNG, WebP or PDF.', { file: 'Unsupported file type.' })

    const key = `receipts/${user.userId}/${randomUUID()}.${type!.ext}`
    await this.storage.put(key, file!.buffer, type!.mime)
    const name = file!.originalname.replace(/[^\w.\- ()]/g, '_').slice(0, 120) || `receipt.${type!.ext}`
    return this.prisma.file.create({
      data: { key, name, mime: type!.mime, size: file!.size, ownerId: user.userId },
      select: { id: true, name: true, mime: true, size: true },
    })
  }

  /** Redirects to a 5-minute signed URL. Only the owner or staff may open a file. */
  @Get(':id')
  async open(@CurrentUser() user: AuthUser, @Param('id') id: string, @Res() res: Response) {
    const file = await this.prisma.file.findUnique({ where: { id } })
    if (!file || (file.ownerId !== user.userId && !isStaff(user.role))) return notFound('File')
    res.setHeader('Cache-Control', 'no-store')
    res.redirect(302, await this.storage.signedUrl(file.key, file.name))
  }
}
