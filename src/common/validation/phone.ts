import { z } from 'zod'

/** "0911 22 33 44", "911223344", "+251-911-223344" → "+251911223344". Ethiopian mobiles only (9… Ethio telecom, 7… Safaricom). */
export function normalizePhone(input: string) {
  const match = /^(?:\+?251|0)?([79]\d{8})$/.exec(input.replace(/[\s().-]/g, ''))
  return match ? `+251${match[1]}` : null
}

/** "+251911223344" → "0911223344": the 10-digit form local services such as Chapa expect. */
export const localPhone = (phone: string) => `0${phone.slice(4)}`

export const phoneSchema = z
  .string()
  .max(20)
  .transform((value, ctx) => normalizePhone(value) ?? (ctx.addIssue({ code: 'custom', message: 'Enter an Ethiopian mobile number, like 0911 223344.' }), z.NEVER))
