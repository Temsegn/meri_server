import { z } from 'zod'
import { phoneSchema } from '../../../common/validation/phone'
import { newPinSchema, pinSchema } from '../../../common/validation/pin'

const proof = z.string().min(20).max(2_000)
/** Shown in the devices list and in sign-in alerts, for example "Tecno Spark 10". */
const device = z.string().trim().min(1).max(80).default('Unknown device')

export const sendCodeSchema = z.object({ phone: phoneSchema })

export const verifyCodeSchema = z.object({
  phone: phoneSchema,
  code: z
    .string()
    .max(20)
    .transform((value) => value.replace(/[\s-]/g, ''))
    .pipe(z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.')),
})

export const registerSchema = z.object({ proof, name: z.string().trim().min(2, 'Enter your name.').max(80), pin: newPinSchema, device })

export const signInSchema = z.object({ proof, pin: pinSchema, device })

export const resetPinSchema = z.object({ proof, pin: newPinSchema, device })

export const changePinSchema = z
  .object({ currentPin: pinSchema, newPin: newPinSchema })
  .refine((body) => body.currentPin !== body.newPin, { message: 'Choose a PIN different from the current one.', path: ['newPin'] })

export const sessionIdSchema = z.string().uuid('Unknown device.')

export const refreshSchema = z.object({ refreshToken: z.string().min(20).max(200) })

export type SendCodeDto = z.infer<typeof sendCodeSchema>
export type VerifyCodeDto = z.infer<typeof verifyCodeSchema>
export type RegisterDto = z.infer<typeof registerSchema>
export type SignInDto = z.infer<typeof signInSchema>
export type RefreshDto = z.infer<typeof refreshSchema>
export type ResetPinDto = z.infer<typeof resetPinSchema>
export type ChangePinDto = z.infer<typeof changePinSchema>
