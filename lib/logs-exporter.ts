import { logs, LogRecord } from "@opentelemetry/api-logs";
import {
  LoggerProvider,
  BatchLogRecordProcessor,
} from "@opentelemetry/sdk-logs";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_VERSION,
} from "@opentelemetry/semantic-conventions";
import type { LogEntry } from "@/lib/logger";

let isInitialized = false;
let loggerProvider: LoggerProvider | null = null;

const LOG_EXPORT_URL =
  process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT ??
  `${process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? "http://localhost:4318"}/v1/logs`;

export function initializeLogsExporter() {
  if (isInitialized || typeof window !== "undefined") {
    return;
  }

  try {
    const resource = resourceFromAttributes({
      [ATTR_SERVICE_NAME]:
        process.env.OTEL_SERVICE_NAME ?? "nextjs-observability-demo",
      [ATTR_SERVICE_VERSION]:
        process.env.npm_package_version ?? "1.0.0",
    });

    const logExporter = new OTLPLogExporter({
      url: LOG_EXPORT_URL,
      headers: {},
    });

    const batchProcessor = new BatchLogRecordProcessor(logExporter, {
      maxExportBatchSize: 20,
      scheduledDelayMillis: 5000,
      exportTimeoutMillis: 30000,
      maxQueueSize: 1000,
    });

    loggerProvider = new LoggerProvider({
      resource,
      processors: [batchProcessor],
    });

    logs.setGlobalLoggerProvider(loggerProvider);
    isInitialized = true;
    console.log("✅ OpenTelemetry logs exporter initialized");
  } catch (error) {
    console.error("❌ Failed to initialize logs exporter:", error);
  }
}

export function exportLogEntry(entry: LogEntry) {
  if (typeof window !== "undefined") {
    return;
  }

  if (!isInitialized) {
    initializeLogsExporter();
  }

  if (!loggerProvider) {
    return;
  }

  try {
    const logger = loggerProvider.getLogger(
      process.env.OTEL_SERVICE_NAME ?? "nextjs-observability-demo",
    );

    const attributes: Record<string, unknown> = {
      ...entry.context,
      "log.level": entry.level,
      "service.name": process.env.OTEL_SERVICE_NAME ?? "nextjs-observability-demo",
    };

    if (entry.error) {
      attributes["error.name"] = entry.error.name;
      attributes["error.message"] = entry.error.message;
      attributes["error.stack"] = entry.error.stack;
    }

    const logRecord: LogRecord = {
      body: entry.message,
      timestamp: Date.now(),
      observedTimestamp: Date.now(),
      severityNumber: getSeverityNumber(entry.level),
      severityText: entry.level.toUpperCase(),
      attributes,
    };

    logger.emit(logRecord);
  } catch (error) {
    console.error("Failed to export log entry:", error);
  }
}

function getSeverityNumber(level: LogEntry["level"]): number {
  switch (level) {
    case "debug":
      return 5;
    case "info":
      return 9;
    case "warn":
      return 13;
    case "error":
      return 17;
    default:
      return 9;
  }
}

export function shutdownLogsExporter(): Promise<void> {
  if (loggerProvider) {
    return loggerProvider.shutdown();
  }
  return Promise.resolve();
}
