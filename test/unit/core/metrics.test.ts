import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Registry } from '../../../src/core/metrics/metrics'

test('counters, cumulative histogram buckets and gauges in the Prometheus text format', () => {
  const r = new Registry()
  r.counter('c_total', 'A counter.')
  r.histogram('h_seconds', 'A histogram.')
  r.inc('c_total', { route: '/a' })
  r.inc('c_total', { route: '/a' }, 2)
  r.observe('h_seconds', { route: '/a' }, 0.03)
  r.observe('h_seconds', { route: '/a' }, 3)
  const text = r.render({ g: ['A gauge.', 7] })
  assert.match(text, /# TYPE c_total counter\nc_total\{route="\/a"\} 3/)
  assert.match(text, /h_seconds_bucket\{route="\/a",le="0.025"\} 0/)
  assert.match(text, /h_seconds_bucket\{route="\/a",le="0.05"\} 1/)
  assert.match(text, /h_seconds_bucket\{route="\/a",le="5"\} 2/)
  assert.match(text, /h_seconds_bucket\{route="\/a",le="\+Inf"\} 2/)
  assert.match(text, /h_seconds_count\{route="\/a"\} 2/)
  assert.match(text, /# TYPE g gauge\ng 7/)
})

test('label values are escaped', () => {
  const r = new Registry()
  r.counter('c_total', 'A counter.')
  r.inc('c_total', { route: 'a"b\\c' })
  assert.match(r.render(), /c_total\{route="a\\"b\\\\c"\} 1/)
})
