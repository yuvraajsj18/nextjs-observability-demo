import { trace } from "@opentelemetry/api";
import { exportLogEntry } from "@/lib/logs-exporter";

export interface LogContext {
  traceId?: string;
  spanId?: string;
  userId?: string;
  requestId?: string;
  sessionId?: string;
  [key: string]: unknown;
}

export interface LogEntry {
  timestamp: string;
  level: "debug" | "info" | "warn" | "error";
  message: string;
  context?: LogContext;
  error?: Error;
}

class Logger {
  private getTraceContext(): Pick<LogContext, "traceId" | "spanId"> {
    try {
      const span = trace.getActiveSpan();
      if (span) {
        const spanContext = span.spanContext();
        return {
          traceId: spanContext.traceId,
          spanId: spanContext.spanId,
        };
      }
    } catch {
      // ignore trace extraction errors
    }
    return {};
  }

  private log(
    level: LogEntry["level"],
    message: string,
    context?: LogContext,
    error?: Error,
  ) {
    const traceContext = this.getTraceContext();
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      context: {
        ...traceContext,
        ...context,
      },
      error,
    };

    const logMethod =
      level === "error"
        ? console.error
        : level === "warn"
          ? console.warn
          : level === "debug"
            ? console.debug
            : console.info;

    if (error) {
      logMethod(`[${level.toUpperCase()}] ${message}`, entry.context, error);
    } else {
      logMethod(`[${level.toUpperCase()}] ${message}`, entry.context);
    }

    if (typeof window === "undefined") {
      try {
        exportLogEntry(entry);
      } catch (exportError) {
        console.error("Failed to export log to OTel:", exportError);
      }
    }

    return entry;
  }

  debug(message: string, context?: LogContext) {
    return this.log("debug", message, context);
  }

  info(message: string, context?: LogContext) {
    return this.log("info", message, context);
  }

  warn(message: string, context?: LogContext) {
    return this.log("warn", message, context);
  }

  error(message: string, error?: Error, context?: LogContext) {
    return this.log("error", message, context, error);
  }

  request(
    method: string,
    url: string,
    statusCode: number,
    duration: number,
    context?: LogContext,
  ) {
    return this.info(`${method} ${url} ${statusCode}`, {
      ...context,
      httpMethod: method,
      httpUrl: url,
      httpStatusCode: statusCode,
      duration,
      type: "request",
    });
  }

  externalCall(
    service: string,
    method: string,
    url: string,
    duration: number,
    success: boolean,
    context?: LogContext,
  ) {
    const level = success ? "info" : "error";
    return this.log(level, `External call to ${service}: ${method} ${url}`, {
      ...context,
      externalService: service,
      httpMethod: method,
      httpUrl: url,
      duration,
      success,
      type: "external_call",
    });
  }

  performance(operation: string, duration: number, context?: LogContext) {
    const level = duration > 1000 ? "warn" : "info";
    return this.log(level, `Performance: ${operation} took ${duration}ms`, {
      ...context,
      operation,
      duration,
      type: "performance",
    });
  }

  business(event: string, context?: LogContext) {
    return this.info(`Business event: ${event}`, {
      ...context,
      event,
      type: "business",
    });
  }

  security(event: string, context?: LogContext) {
    return this.warn(`Security event: ${event}`, {
      ...context,
      event,
      type: "security",
    });
  }
}

export const logger = new Logger();

export const log = {
  debug: (message: string, context?: LogContext) =>
    logger.debug(message, context),
  info: (message: string, context?: LogContext) =>
    logger.info(message, context),
  warn: (message: string, context?: LogContext) =>
    logger.warn(message, context),
  error: (message: string, error?: Error, context?: LogContext) =>
    logger.error(message, error, context),
};

