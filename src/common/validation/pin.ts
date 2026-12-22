import { z } from 'zod'

const FOUR_DIGITS = /^\d{4}$/

/** Rejects the PINs people guess first: one digit four times (1111) and straight runs (1234, 9876). */
export function isGuessablePin(pin: string) {
  const steps = [...pin].slice(1).map((digit, i) => Number(digit) - Number(pin[i]))
  return [0, 1, -1].some((step) => steps.every((s) => s === step))
}

/** A PIN being chosen. */
export const newPinSchema = z
  .string()
  .regex(FOUR_DIGITS, 'Enter 4 digits.')
  .refine((pin) => !isGuessablePin(pin), 'This PIN is easy to guess. Choose another one.')

/** A PIN being entered to sign in or confirm something. */
export const pinSchema = z.string().regex(FOUR_DIGITS, 'Enter your 4-digit PIN.')
