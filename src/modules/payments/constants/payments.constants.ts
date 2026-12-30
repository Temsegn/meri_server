/** Checkouts one user may start in an hour: each one asks Chapa for a payment page. */
export const CHECKOUTS_PER_HOUR = 5
/** A checkout not paid within this time is closed as failed. */
export const PAY_WITHIN_HOURS = 24
/** A phone prompt waits this long for the customer; until then no second charge is started. */
export const CHARGE_WAIT_MINUTES = 5
/** The background check looks at payments at least this old (the app checks newer ones itself) … */
export const RECHECK_AFTER_MINUTES = 2
/** … this many per run, every 10 minutes. */
export const RECHECK_BATCH = 50
export const RECHECK_EVERY_MS = 10 * 60_000
