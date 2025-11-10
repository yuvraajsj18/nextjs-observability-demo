# Monitor Next.js with OpenTelemetry + SigNoz

This repository follows the SigNoz instrumentation guide for the `with-supabase` Next.js template. It demonstrates how to capture traces, metrics, and logs locally with Jaeger/Zipkin and forward the same flows to SigNoz for production-grade observability.

## 1. Create and Configure the App

```bash
npx create-next-app@latest nextjs-observability-demo --example with-supabase
cd nextjs-observability-demo
cp .env.example .env.local
```

Update `.env.local` with your Supabase credentials and the OpenTelemetry env vars that ship spans/logs to the local collector:

```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your_supabase_anon_key
OTEL_SERVICE_NAME=nextjs-observability-demo
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://localhost:4318/v1/traces
OTEL_EXPORTER_OTLP_TRACES_PROTOCOL=http/protobuf
OTEL_LOG_LEVEL=debug
NEXT_OTEL_VERBOSE=1
```

> `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` is optional—if you omit it, the log exporter uses the base `OTEL_EXPORTER_OTLP_ENDPOINT` and appends `/v1/logs`.

## 2. Auto-Instrument Next.js

The root-level `instrumentation.ts` registers [`@vercel/otel`](https://nextjs.org/docs/app/guides/open-telemetry), enables fetch context propagation, and spins up the OpenTelemetry logs exporter so traces + logs share the same `traceId`/`spanId` automatically:

```ts
import { registerOTel } from '@vercel/otel'
import { initializeLogsExporter } from './lib/logs-exporter'

export function register() {
  registerOTel({
    serviceName: process.env.OTEL_SERVICE_NAME ?? 'nextjs-observability-demo',
    instrumentationConfig: {
      fetch: {
        propagateContextUrls: [/jsonplaceholder\.typicode\.com/, /httpbin\.org/],
        resourceNameTemplate: '{http.method} {http.host}{http.target}',
      },
    },
  })

  initializeLogsExporter()
}
```

Just run the dev server (append `-- --port 3001` if you prefer to mirror the article’s alternate port):

```bash
npm run dev
curl http://localhost:3000/auth/login
```

Next.js logs now include instrumentation build messages plus detailed span emission thanks to `NEXT_OTEL_VERBOSE=1`.

## 3. Structured Logging with Trace Correlation

### 3.1 Install the logging toolchain

```bash
npm install -E \
  @opentelemetry/api@1.9.0 \
  @opentelemetry/resources@2.2.0 \
  @opentelemetry/semantic-conventions@1.38.0 \
  @opentelemetry/api-logs@0.207.0 \
  @opentelemetry/sdk-logs@0.207.0 \
  @opentelemetry/exporter-logs-otlp-http@0.207.0 \
  pino
```

Why these versions?

- `@opentelemetry/api@1.9.0` keeps us `<1.10.0`, which is the range required by the 0.207.x log SDK while still satisfying `@vercel/otel`.
- `@opentelemetry/resources@2.2.0` (and matching semantic conventions) meets `@vercel/otel`'s `>=2.0.0` peer requirement, which eliminates runtime errors such as `attributeCountLimit` being undefined when the logger provider boots.

Together with the `0.207.x` log packages, this combo prevents TypeScript/runtime issues like `addLogRecordProcessor` missing on `LoggerProvider`.

### 3.2 Server logger (`lib/logger.ts` + `lib/logs-exporter.ts`)

- `logger` exposes `debug/info/warn/error` plus helpers like `request`, `externalCall`, `performance`, etc.
- Every log automatically picks up the active span context via `@opentelemetry/api` and mirrors the entry to `console`.
- On the server it forwards the entry to `exportLogEntry`, which uses `LoggerProvider`, `BatchLogRecordProcessor`, and `OTLPLogExporter` (HTTP/Protobuf) to send structured logs to `http://localhost:4318/v1/logs` (override with `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`).
- `shutdownLogsExporter()` is available if you need explicit teardown during tests.

### 3.3 Optional high-performance console logging (`lib/pino-logger.ts`)

Use `serverLogger.info(...)` when you want Pino-formatted output on the server (e.g., JSON logs in containerized prod). It still injects span context via `mixin`, and you can add helpers such as `logExternalCall` or `logDbOperation` for richer metadata.

### 3.4 Browser logging + ingestion API

- `lib/browser-logger.ts` is a `'use client'` module that buffers logs in memory, enriches each entry with session IDs, URLs, user agents, and trace context, and periodically POSTS everything to `/api/logs`.
- Global `error` + `unhandledrejection` handlers automatically send fatal events with stack traces to the backend.
- `app/api/logs/route.ts` validates the payload, tags every entry with `source="browser"`, and simply delegates to the server-side `logger`, so browser logs flow through the exact same OpenTelemetry exporter and hit SigNoz next to server logs.

### 3.5 Demo page (`/logs-demo`)

Visit `/logs-demo` to trigger:

1. A **server action** that emits both an info log and a simulated error via `logger`.
2. Two **client buttons** wired to `browserLog.info` / `browserLog.error`.

Open SigNoz → Logs, filter by `service.name="nextjs-observability-demo"`, and switch between `source="server"` and `source="browser"` to verify end-to-end ingestion. Click any log’s trace ID to jump straight into the distributed trace view.

## 4. Run the Collector + Jaeger Dev Stack

A portable stack that mirrors the Vercel dev setup lives in `infra/observability/`:

```bash
cd infra/observability
cp .env.example .env  # fill in SigNoz creds when ready
OTELCOL_IMG=otel/opentelemetry-collector-contrib:latest docker compose up -d
``` 

Services that come online:

- OpenTelemetry Collector (ports `4317`, `4318`, health `1888`, Prom endpoint `8889`)
- Jaeger UI on [http://localhost:16686](http://localhost:16686)
- Zipkin UI on [http://localhost:9411](http://localhost:9411)
- Prometheus on [http://localhost:9090](http://localhost:9090)

Check status and logs:

```bash
docker compose ps
docker compose logs otel-collector --tail=20
```

### `otel-collector-config.yaml`

The collector accepts OTLP over HTTP/GRPC, batches data, and fans out to Jaeger, Zipkin, Prometheus, and SigNoz simultaneously:

- Local debugging: `debug`, `zipkin`, `otlp/jaeger`
- Production forwarding: `otlp/signoz`
- Structured logs: `logs` pipeline → `debug` + `otlp/signoz`

Use the provided `prometheus.yaml` if you want to scrape the collector’s Prom exporter automatically.

## 5. Wire Up SigNoz

1. Create a SigNoz Cloud account and grab the ingestion key + regional endpoint (`ingest.<region>.signoz.cloud:443`).
2. Populate `infra/observability/.env`:

   ```env
   SIGNOZ_ENDPOINT=ingest.us.signoz.cloud:443
   SIGNOZ_INGESTION_KEY=your-signoz-key
   ```

3. Restart the stack to pick up the secrets:

   ```bash
   docker compose down
   docker compose up -d
   docker compose logs otel-collector | grep signoz
   ```

4. Generate traffic again (`curl http://localhost:3000/protected`). The SigNoz “Services” tab should now list `nextjs-observability-demo`. Dive into APM charts (latency, RPS, Apdex) and pivot directly into the correlated traces/logs.

> You can technically export spans directly from `@vercel/otel` using `OTLPHttpJsonTraceExporter`, but keeping the collector in the middle allows dual-delivery (Jaeger + SigNoz) and better batching/retries.

## 6. Troubleshooting Cheatsheet

| Issue | Cause | Fix |
| --- | --- | --- |
| Collector keeps restarting | Bad YAML or invalid env vars | `docker compose logs otel-collector` |
| `onError` logs from Next.js | Collector unreachable | Ensure `OTEL_EXPORTER_OTLP_*` use `http://localhost:4318` and the stack is running |
| No data in SigNoz | Missing key/region | Double-check `.env` secrets and restart compose |
| Docker won’t start | Docker Desktop stopped | Start Docker manually, then rerun compose |
| No fetch spans | `NEXT_OTEL_FETCH_DISABLED=1` set | Remove the env var to re-enable auto fetch instrumentation |
| Browser logs missing | `/api/logs` failing or collector logs pipeline disabled | Check browser devtools + SigNoz log filters and confirm the `logs` pipeline is enabled |

## 7. Useful Commands

```bash
# Local dev (port 3000 by default)
npm run dev

# Trigger Edge/Node spans
curl http://localhost:3000
curl http://localhost:3000/protected
curl http://localhost:3000/auth/login

# Verbose instrumentation debugging
NEXT_OTEL_VERBOSE=1 npm run dev

# Send structured browser logs manually
curl -X POST http://localhost:3000/api/logs \
  -H "content-type: application/json" \
  -d '[{"level":"info","message":"hello from curl","context":{"source":"browser"}}]'

# Generate load for dashboards
for i in {1..10}; do curl -s http://localhost:3000/protected > /dev/null; done
```

From here you can expand with custom instrumentations (e.g., manual spans around DB queries), add logs via OTLP log pipelines, or deploy the collector stack on the same cluster where your Next.js app runs.
