import pino, { type LoggerOptions } from "pino";
import { trace } from "@opentelemetry/api";
import type { LogContext } from "@/lib/logger";

const createPinoConfig = (
  environment: string = process.env.NODE_ENV ?? "development",
): LoggerOptions => ({
  name: "nextjs-observability-demo",
  level: environment === "production" ? "info" : "debug",
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: {
    level: (label) => ({ level: label }),
  },
  mixin: () => {
    const span = trace.getActiveSpan();
    const spanContext = span?.spanContext();
    return {
      traceId: spanContext?.traceId,
      spanId: spanContext?.spanId,
      environment,
    };
  },
});

export const pinoLogger = pino(createPinoConfig());

export class PinoLogger {
  constructor(private readonly logger = pinoLogger) {}

  private enrichContext(context: LogContext = {}): LogContext {
    const span = trace.getActiveSpan();
    const spanContext = span?.spanContext();
    return {
      traceId: spanContext?.traceId,
      spanId: spanContext?.spanId,
      timestamp: new Date().toISOString(),
      ...context,
    };
  }

  debug(message: string, context?: LogContext) {
    this.logger.debug(this.enrichContext(context), message);
  }

  info(message: string, context?: LogContext) {
    this.logger.info(this.enrichContext(context), message);
  }

  warn(message: string, context?: LogContext) {
    this.logger.warn(this.enrichContext(context), message);
  }

  error(message: string, error?: Error, context?: LogContext) {
    const enrichedContext = this.enrichContext(context);
    if (error) {
      enrichedContext.error = {
        name: error.name,
        message: error.message,
        stack: error.stack,
      };
    }
    this.logger.error(enrichedContext, message);
  }

  logRequest(
    req: {
      method?: string;
      url?: string;
      headers?: Record<string, unknown>;
      connection?: { remoteAddress?: string };
    },
    context?: LogContext,
  ) {
    this.info("HTTP Request", {
      ...context,
      method: req.method,
      url: req.url,
      userAgent: req.headers?.["user-agent"],
      ip: req.headers?.["x-forwarded-for"] ?? req.connection?.remoteAddress,
    });
  }

  logDbOperation(
    operation: string,
    table: string,
    durationMs: number,
    context?: LogContext,
  ) {
    this.info("Database Operation", {
      ...context,
      operation,
      table,
      duration: `${durationMs}ms`,
    });
  }

  logExternalCall(
    url: string,
    method: string,
    statusCode: number,
    durationMs: number,
    context?: LogContext,
  ) {
    this.info("External API Call", {
      ...context,
      url,
      method,
      statusCode,
      duration: `${durationMs}ms`,
    });
  }
}

export const serverLogger = new PinoLogger();

