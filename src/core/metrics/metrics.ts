/** Request latency buckets in seconds: fine below 100 ms where most answers are, coarse above. */
export const LATENCY_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]

type Histogram = { buckets: number[]; sum: number; count: number }

const escape = (value: string) => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')
const labels = (pairs: Record<string, string>) =>
  `{${Object.entries(pairs)
    .map(([key, value]) => `${key}="${escape(value)}"`)
    .join(',')}}`

/** Counters and histograms kept in memory and written in the Prometheus text format. */
export class Registry {
  private readonly counters = new Map<string, Map<string, number>>()
  private readonly histograms = new Map<string, Map<string, Histogram>>()
  private readonly help = new Map<string, [type: string, text: string]>()

  counter(name: string, text: string) {
    this.help.set(name, ['counter', text])
    this.counters.set(name, new Map())
  }

  histogram(name: string, text: string) {
    this.help.set(name, ['histogram', text])
    this.histograms.set(name, new Map())
  }

  inc(name: string, pairs: Record<string, string>, by = 1) {
    const series = this.counters.get(name)!
    const key = labels(pairs)
    series.set(key, (series.get(key) ?? 0) + by)
  }

  observe(name: string, pairs: Record<string, string>, seconds: number) {
    const series = this.histograms.get(name)!
    const key = JSON.stringify(pairs)
    let h = series.get(key)
    if (!h) series.set(key, (h = { buckets: LATENCY_BUCKETS.map(() => 0), sum: 0, count: 0 }))
    LATENCY_BUCKETS.forEach((bound, i) => {
      if (seconds <= bound) h.buckets[i]++
    })
    h.sum += seconds
    h.count++
  }

  /** Everything recorded, plus `gauges` measured just now (name → [help, value]). */
  render(gauges: Record<string, [text: string, value: number]> = {}) {
    const lines: string[] = []
    for (const [name, series] of this.counters) {
      const [type, text] = this.help.get(name)!
      lines.push(`# HELP ${name} ${text}`, `# TYPE ${name} ${type}`)
      for (const [key, value] of series) lines.push(`${name}${key} ${value}`)
    }
    for (const [name, series] of this.histograms) {
      const [type, text] = this.help.get(name)!
      lines.push(`# HELP ${name} ${text}`, `# TYPE ${name} ${type}`)
      for (const [key, h] of series) {
        const pairs = JSON.parse(key) as Record<string, string>
        LATENCY_BUCKETS.forEach((bound, i) => lines.push(`${name}_bucket${labels({ ...pairs, le: String(bound) })} ${h.buckets[i]}`))
        lines.push(`${name}_bucket${labels({ ...pairs, le: '+Inf' })} ${h.count}`, `${name}_sum${labels(pairs)} ${h.sum}`, `${name}_count${labels(pairs)} ${h.count}`)
      }
    }
    for (const [name, [text, value]] of Object.entries(gauges)) lines.push(`# HELP ${name} ${text}`, `# TYPE ${name} gauge`, `${name} ${value}`)
    return `${lines.join('\n')}\n`
  }
}
