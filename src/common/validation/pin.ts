import { z } from 'zod'

/** The app PIN: exactly 6 digits, any digits (the user chooses; no "easy PIN" rule). */
export const PIN_LENGTH = 6

const SIX_DIGITS = /^\d{6}$/

/** A PIN being chosen. */
export const newPinSchema = z.string().regex(SIX_DIGITS, 'Enter 6 digits.')

/** A PIN being entered to sign in or confirm something. */
export const pinSchema = z.string().regex(SIX_DIGITS, 'Enter your 6-digit PIN.')
