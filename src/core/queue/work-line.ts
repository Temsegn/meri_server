import { busy } from '../http/busy'

/**
 * Runs heavy work a few at a time; the rest wait their turn. When too many are waiting, new work is refused with
 * 503 BUSY right away instead of piling up until the server runs out of memory.
 */
export class WorkLine {
  private running = 0
  private readonly waiting: (() => void)[] = []

  constructor(
    private readonly parallel: number,
    private readonly maxWaiting: number,
  ) {}

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.running < this.parallel) {
      this.running++
    } else {
      if (this.waiting.length >= this.maxWaiting) throw busy()
      // The finishing task hands its place straight to us, so `running` doesn't change.
      await new Promise<void>((resolve) => this.waiting.push(resolve))
    }
    try {
      return await work()
    } finally {
      const next = this.waiting.shift()
      if (next) next()
      else this.running--
    }
  }
}
