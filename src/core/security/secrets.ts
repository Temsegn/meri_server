import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { env } from '../config/env'

/** A random secret for links and refresh tokens: 32 bytes, URL-safe. */
export const randomToken = () => randomBytes(32).toString('base64url')

/** Random digits for SMS and email codes, leading zeros kept. */
export const randomDigits = (length: number) => String(randomInt(0, 10 ** length)).padStart(length, '0')

/** For values that are already random (refresh tokens): fast lookup, useless to anyone who reads the database. */
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

/**
 * For guessable values (6-digit codes): keyed with APP_SECRET and a purpose, so a database leak alone can't test
 * guesses, and a digest made for one purpose never matches another.
 */
export const digest = (purpose: string, value: string) => createHmac('sha256', env.APP_SECRET).update(`${purpose}:${value}`).digest('hex')

/** Compares two digests in constant time. */
export function sameDigest(a: string, b: string) {
  const left = Buffer.from(a, 'hex')
  const right = Buffer.from(b, 'hex')
  return left.length === right.length && timingSafeEqual(left, right)
}
