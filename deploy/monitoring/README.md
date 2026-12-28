# Monitoring

- `prometheus.yml`: scrapes `GET /api/v1/metrics` on each API instance (bearer `METRICS_TOKEN`; the endpoint is off when it is unset).
- `alerts.yml`: error rate, P95/P99 latency, 503 BUSY, job lag and give-ups, event-loop delay, instance down.
- `grafana-dashboard.json`: import in Grafana (Dashboards → Import), pick the Prometheus data source.

Health: `/api/v1/health` (process + database, used by Render), `/api/v1/health/live` (process only),
`/api/v1/health/ready` (503 while the database is down or the instance is shutting down).

Logs are one JSON object per line in production (`LOG_FORMAT=text` for readable lines). Each request line has
method, route, status, ms, requestId and userId; the same requestId is returned to the client in `X-Request-Id`.
