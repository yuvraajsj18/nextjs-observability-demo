import { registerOTel } from "@vercel/otel";
import { initializeLogsExporter } from "./lib/logs-exporter";

export function register() {
  registerOTel({
    serviceName: process.env.OTEL_SERVICE_NAME ?? "nextjs-observability-demo",
    instrumentationConfig: {
      fetch: {
        propagateContextUrls: [
          /jsonplaceholder\.typicode\.com/,
          /httpbin\.org/,
          /api\.openweathermap\.org/,
        ],
        ignoreUrls: [],
        resourceNameTemplate: "{http.method} {http.host}{http.target}",
      },
    },
  });

  if (process.env.NEXT_RUNTIME === "nodejs") {
    initializeLogsExporter();
  }
}
