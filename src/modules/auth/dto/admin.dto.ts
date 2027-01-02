import { z } from 'zod'
import { emailSchema as email } from '../../../common/validation/email'
import { codeSchema, deviceSchema, proofSchema } from './auth.dto'

/** Any length: every sign-in also needs an emailed code, and 5 wrong passwords lock the account. */
const newPassword = z.string().min(1, 'Enter a password.').max(128)

export const adminSignInSchema = z.object({ email, password: z.string().min(1).max(128) })

export const adminVerifySchema = z.object({ challenge: z.string().min(20).max(2_000), code: codeSchema, device: deviceSchema })

export const inviteAdminSchema = z.object({ /** Left out: taken from the email. */ name: z.string().trim().min(2, 'Enter the name.').max(80).optional(), email })

export const forgotPasswordSchema = z.object({ email })

export const verifyResetSchema = z.object({ email, code: codeSchema })

export const resetPasswordSchema = z.object({ proof: proofSchema, newPassword })

/** The emailed link proves the address, so accepting needs only the token and the new password. */
export const acceptInviteSchema = z.object({ token: z.string().min(20).max(100), password: newPassword, device: deviceSchema })

export const changePasswordSchema = z
  .object({ currentPassword: z.string().min(1).max(128), newPassword })
  .refine((body) => body.currentPassword !== body.newPassword, { message: 'Choose a password different from the current one.', path: ['newPassword'] })

export type AdminSignInDto = z.infer<typeof adminSignInSchema>
export type AdminVerifyDto = z.infer<typeof adminVerifySchema>
export type InviteAdminDto = z.infer<typeof inviteAdminSchema>
export type ForgotPasswordDto = z.infer<typeof forgotPasswordSchema>
export type VerifyResetDto = z.infer<typeof verifyResetSchema>
export type ResetPasswordDto = z.infer<typeof resetPasswordSchema>
export type AcceptInviteDto = z.infer<typeof acceptInviteSchema>
export type ChangePasswordDto = z.infer<typeof changePasswordSchema>
