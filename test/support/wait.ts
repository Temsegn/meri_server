import { setTimeout as sleep } from 'node:timers/promises'

/** Polls until `check` returns true, or fails after `ms`. */
export async function waitFor(check: () => Promise<boolean>, ms = 5_000) {
  const until = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > until) throw new Error('Timed out waiting.')
    await sleep(50)
  }
}
