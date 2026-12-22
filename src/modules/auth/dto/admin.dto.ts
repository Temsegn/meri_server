import { z } from 'zod'
import { phoneSchema } from '../../../common/validation/phone'
import { codeSchema, deviceSchema, proofSchema } from './auth.dto'

const email = z.string().trim().toLowerCase().email('Enter a valid email.').max(200)
const newPassword = z.string().min(12, 'Use at least 12 characters.').max(128)

export const adminSignInSchema = z.object({ email, password: z.string().min(1).max(128) })

export const adminVerifySchema = z.object({ challenge: z.string().min(20).max(2_000), code: codeSchema, device: deviceSchema })

export const inviteAdminSchema = z.object({ name: z.string().trim().min(2, 'Enter the name.').max(80), email, phone: phoneSchema })

export const forgotPasswordSchema = z.object({ email })

export const acceptInviteSchema = z.object({ token: z.string().min(20).max(100), proof: proofSchema, password: newPassword, device: deviceSchema })

export const changePasswordSchema = z
  .object({ currentPassword: z.string().min(1).max(128), newPassword })
  .refine((body) => body.currentPassword !== body.newPassword, { message: 'Choose a password different from the current one.', path: ['newPassword'] })

export type AdminSignInDto = z.infer<typeof adminSignInSchema>
export type AdminVerifyDto = z.infer<typeof adminVerifySchema>
export type InviteAdminDto = z.infer<typeof inviteAdminSchema>
export type ForgotPasswordDto = z.infer<typeof forgotPasswordSchema>
export type AcceptInviteDto = z.infer<typeof acceptInviteSchema>
export type ChangePasswordDto = z.infer<typeof changePasswordSchema>
