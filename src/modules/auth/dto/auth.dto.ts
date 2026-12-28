import { z } from 'zod'
import { nameSchema } from '../../../common/validation/name'
import { emailSchema } from '../../../common/validation/email'
import { newPinSchema, pinSchema } from '../../../common/validation/pin'

export const proofSchema = z.string().min(20).max(2_000)
/** Shown in the devices list and in sign-in alerts, for example "Tecno Spark 10". */
export const deviceSchema = z.string().trim().min(1).max(80).default('Unknown device')

export const sendCodeSchema = z.object({ email: emailSchema })

/** The 6-digit emailed code; spaces and dashes from copying are ignored. */
export const codeSchema = z
  .string()
  .max(20)
  .transform((value) => value.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.'))

export const verifyCodeSchema = z.object({ email: emailSchema, code: codeSchema })

export const registerSchema = z.object({ proof: proofSchema, name: nameSchema, pin: newPinSchema, device: deviceSchema })

/** A known device or a new one: email and PIN only, no code. */
export const signInSchema = z.object({ email: emailSchema, pin: pinSchema, device: deviceSchema })

export const resetPinSchema = z.object({ proof: proofSchema, pin: newPinSchema, device: deviceSchema })

/** A deleted account comes back with a new PIN. */
export const restoreSchema = resetPinSchema

export const changePinSchema = z
  .object({ currentPin: pinSchema, newPin: newPinSchema })
  .refine((body) => body.currentPin !== body.newPin, { message: 'Choose a PIN different from the current one.', path: ['newPin'] })

/** App users send their PIN, super admins their password. */
export const confirmSchema = z
  .object({ pin: pinSchema.optional(), password: z.string().min(1).max(128).optional() })
  .refine((body) => Boolean(body.pin) !== Boolean(body.password), { message: 'Send your PIN or your password.', path: ['pin'] })

/** `proof` is for the new email (email/code then email/verify); `confirmToken` from /auth/confirm. */
export const changeEmailSchema = z.object({ proof: proofSchema, confirmToken: z.string().min(20).max(2_000) })

export const sessionIdSchema = z.string().uuid('Unknown device.')

export const refreshSchema = z.object({ refreshToken: z.string().min(20).max(200) })

export type SendCodeDto = z.infer<typeof sendCodeSchema>
export type VerifyCodeDto = z.infer<typeof verifyCodeSchema>
export type RegisterDto = z.infer<typeof registerSchema>
export type SignInDto = z.infer<typeof signInSchema>
export type RefreshDto = z.infer<typeof refreshSchema>
export type ResetPinDto = z.infer<typeof resetPinSchema>
export type RestoreDto = z.infer<typeof restoreSchema>
export type ChangePinDto = z.infer<typeof changePinSchema>
export type ConfirmDto = z.infer<typeof confirmSchema>
export type ChangeEmailDto = z.infer<typeof changeEmailSchema>
