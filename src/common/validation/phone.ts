import { z } from 'zod'

/** "0911 22 33 44", "911223344", "+251-911-223344" → "+251911223344". Ethiopian mobiles only (9… Ethio telecom, 7… Safaricom). */
export function normalizePhone(input: string) {
  const match = /^(?:\+?251|0)?([79]\d{8})$/.exec(input.replace(/[\s().-]/g, ''))
  return match ? `+251${match[1]}` : null
}

export const phoneSchema = z
  .string()
  .max(20)
  .transform((value, ctx) => normalizePhone(value) ?? (ctx.addIssue({ code: 'custom', message: 'Enter an Ethiopian mobile number, like 0911 223344.' }), z.NEVER))
