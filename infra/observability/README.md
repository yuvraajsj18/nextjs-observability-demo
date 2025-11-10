# Observability Stack

This folder mirrors the SigNoz guide for running a local OpenTelemetry Collector alongside Jaeger, Zipkin, and Prometheus.

## Quickstart

```bash
cp .env.example .env               # add SigNoz endpoint + key
OTELCOL_IMG=otel/opentelemetry-collector-contrib:latest docker compose up -d
```

Ports:
- Collector OTLP gRPC `4317`
- Collector OTLP HTTP `4318`
- Jaeger UI `16686`
- Zipkin UI `9411`
- Prometheus `9090`
- Collector metrics `8889`

## Workflow

1. Bring the stack up.
2. Start `npm run dev` from the Next.js project root.
3. Hit routes (`curl http://localhost:3000/protected`) and the `/logs-demo` page.
4. Inspect traces in Jaeger, view structured logs in SigNoz (`source="browser"` / `"server"` filters), and verify the Prometheus scrape endpoint.

Restart to apply config changes:

```bash
docker compose down
docker compose up -d
docker compose logs otel-collector --tail=50
```

## Troubleshooting

- YAML errors → collector exits immediately: check `docker compose logs otel-collector`.
- No spans → confirm `.env.local` OTLP endpoints and that the stack is running.
- SigNoz empty → verify `.env` secrets and regional endpoint (`ingest.<region>.signoz.cloud:443`).
- No logs flowing → ensure `/api/logs` is reachable from the browser and the collector `logs` pipeline (see `otel-collector-config.yaml`) is enabled.
