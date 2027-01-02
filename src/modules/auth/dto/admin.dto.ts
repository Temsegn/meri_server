import { z } from 'zod'
import { emailSchema as email } from '../../../common/validation/email'
import { codeSchema, deviceSchema } from './auth.dto'

const newPassword = z.string().min(12, 'Use at least 12 characters.').max(128)

export const adminSignInSchema = z.object({ email, password: z.string().min(1).max(128) })

export const adminVerifySchema = z.object({ challenge: z.string().min(20).max(2_000), code: codeSchema, device: deviceSchema })

export const inviteAdminSchema = z.object({ name: z.string().trim().min(2, 'Enter the name.').max(80), email })

export const forgotPasswordSchema = z.object({ email })

export const resetPasswordSchema = z.object({ email, code: codeSchema, newPassword })

/** The emailed link proves the address, so accepting needs only the token and the new password. */
export const acceptInviteSchema = z.object({ token: z.string().min(20).max(100), password: newPassword, device: deviceSchema })

export const changePasswordSchema = z
  .object({ currentPassword: z.string().min(1).max(128), newPassword })
  .refine((body) => body.currentPassword !== body.newPassword, { message: 'Choose a password different from the current one.', path: ['newPassword'] })

export type AdminSignInDto = z.infer<typeof adminSignInSchema>
export type AdminVerifyDto = z.infer<typeof adminVerifySchema>
export type InviteAdminDto = z.infer<typeof inviteAdminSchema>
export type ForgotPasswordDto = z.infer<typeof forgotPasswordSchema>
export type ResetPasswordDto = z.infer<typeof resetPasswordSchema>
export type AcceptInviteDto = z.infer<typeof acceptInviteSchema>
export type ChangePasswordDto = z.infer<typeof changePasswordSchema>
