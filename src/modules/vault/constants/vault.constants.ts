/** The sync scope of this module: its per-user lock. */
export const VAULT_SCOPE = 'vault'

export const VAULT_LIMITS = {
  /** PBKDF2 rounds: fewer would make the master password cheap to guess from a stolen copy. */
  minIterations: 100_000,
  maxIterations: 10_000_000,
  /** Base64 characters of ciphertext (about 70 KB, some 300 passwords), so a save fits the API's 100 kb request cap. */
  data: 96_000,
} as const
