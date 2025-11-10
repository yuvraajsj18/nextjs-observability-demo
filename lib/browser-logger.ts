"use client";

import { trace } from "@opentelemetry/api";
import type { LogContext } from "@/lib/logger";

export interface BrowserLogEntry {
  level: "debug" | "info" | "warn" | "error";
  message: string;
  context?: LogContext;
  timestamp: string;
  url?: string;
  userAgent?: string;
  error?: {
    name: string;
    message: string;
    stack?: string;
  };
}

class BrowserLogger {
  private logs: BrowserLogEntry[] = [];
  private readonly maxLogs = 1000;
  private readonly flushInterval = 10000;
  private readonly collectorUrl = "/api/logs";

  constructor() {
    if (typeof window !== "undefined") {
      this.setupGlobalErrorHandlers();
      this.startPeriodicFlush();
    }
  }

  private enrichContext(context: LogContext = {}): LogContext {
    const span = trace.getActiveSpan();
    const spanContext = span?.spanContext();

    return {
      traceId: spanContext?.traceId ?? "no-trace",
      spanId: spanContext?.spanId ?? "no-span",
      url: window.location.href,
      userAgent: navigator.userAgent,
      sessionId: this.getSessionId(),
      ...context,
    };
  }

  private getSessionId() {
    if (typeof sessionStorage === "undefined") {
      return "unknown-session";
    }
    let sessionId = sessionStorage.getItem("session-id");
    if (!sessionId) {
      sessionId = crypto.randomUUID();
      sessionStorage.setItem("session-id", sessionId);
    }
    return sessionId;
  }

  private createLogEntry(
    level: BrowserLogEntry["level"],
    message: string,
    context?: LogContext,
    error?: Error,
  ): BrowserLogEntry {
    const entry: BrowserLogEntry = {
      level,
      message,
      context: this.enrichContext(context),
      timestamp: new Date().toISOString(),
      url: window.location.href,
      userAgent: navigator.userAgent,
    };

    if (error) {
      entry.error = {
        name: error.name,
        message: error.message,
        stack: error.stack,
      };
    }

    return entry;
  }

  private addLog(entry: BrowserLogEntry) {
    this.logs.push(entry);
    if (this.logs.length > this.maxLogs) {
      this.logs = this.logs.slice(-this.maxLogs);
    }
  }

  private setupGlobalErrorHandlers() {
    window.addEventListener("error", (event) => {
      this.error("Unhandled Error", event.error, {
        event: "unhandled_error",
        filename: event.filename,
        lineno: event.lineno,
        colno: event.colno,
      });
    });

    window.addEventListener("unhandledrejection", (event) => {
      const reason = event.reason instanceof Error ? event.reason : new Error(String(event.reason));
      this.error("Unhandled Promise Rejection", reason, {
        event: "unhandled_rejection",
        reason: reason.message,
      });
    });
  }

  private startPeriodicFlush() {
    setInterval(() => {
      this.flush();
    }, this.flushInterval);

    window.addEventListener("beforeunload", () => {
      this.flush();
    });
  }

  private async postLogs(payload: BrowserLogEntry[]) {
    const response = await fetch(this.collectorUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      keepalive: true,
    });

    if (!response.ok) {
      throw new Error(response.statusText);
    }
  }

  async flush() {
    if (this.logs.length === 0) return;

    const logsToSend = [...this.logs];
    this.logs = [];

    try {
      await this.postLogs(logsToSend);
    } catch (error) {
      console.error("Error sending logs:", error);
      this.logs.unshift(...logsToSend);
    }
  }

  debug(message: string, context?: LogContext) {
    const entry = this.createLogEntry("debug", message, context);
    this.addLog(entry);
    console.debug(`[BROWSER DEBUG] ${message}`, entry.context);
  }

  info(message: string, context?: LogContext) {
    const entry = this.createLogEntry("info", message, context);
    this.addLog(entry);
    console.info(`[BROWSER INFO] ${message}`, entry.context);
  }

  warn(message: string, context?: LogContext) {
    const entry = this.createLogEntry("warn", message, context);
    this.addLog(entry);
    console.warn(`[BROWSER WARN] ${message}`, entry.context);
  }

  error(message: string, error?: Error, context?: LogContext) {
    const entry = this.createLogEntry("error", message, context, error);
    this.addLog(entry);
    console.error(`[BROWSER ERROR] ${message}`, entry.context, error);
  }

  logNavigation(from: string, to: string) {
    this.info("Navigation", {
      event: "navigation",
      from,
      to,
      timing: performance.now(),
    });
  }

  logUserInteraction(action: string, element?: string, context?: LogContext) {
    this.info("User Interaction", {
      ...context,
      event: "user_interaction",
      action,
      element,
      timing: performance.now(),
    });
  }

  logApiCall(
    url: string,
    method: string,
    status: number,
    duration: number,
    context?: LogContext,
  ) {
    const level = status >= 500 ? "error" : status >= 400 ? "warn" : status >= 300 ? "info" : "info";
    const entry = this.createLogEntry(level, `API Call: ${method} ${url}`, {
      ...context,
      event: "api_call",
      url,
      method,
      status,
      duration,
    });
    this.addLog(entry);
    const consoleMethod =
      level === "error" ? console.error : level === "warn" ? console.warn : console.info;
    consoleMethod(`[BROWSER ${level.toUpperCase()}] API Call`, entry.context);
  }

  getLogs() {
    return [...this.logs];
  }

  clearLogs() {
    this.logs = [];
  }
}

export const browserLogger = new BrowserLogger();

export const browserLog = {
  debug: (message: string, context?: LogContext) =>
    browserLogger.debug(message, context),
  info: (message: string, context?: LogContext) =>
    browserLogger.info(message, context),
  warn: (message: string, context?: LogContext) =>
    browserLogger.warn(message, context),
  error: (message: string, error?: Error, context?: LogContext) =>
    browserLogger.error(message, error, context),
  navigation: (from: string, to: string) => browserLogger.logNavigation(from, to),
  userInteraction: (
    action: string,
    element?: string,
    context?: LogContext,
  ) => browserLogger.logUserInteraction(action, element, context),
  apiCall: (
    url: string,
    method: string,
    status: number,
    duration: number,
    context?: LogContext,
  ) => browserLogger.logApiCall(url, method, status, duration, context),
  flush: () => browserLogger.flush(),
  getLogs: () => browserLogger.getLogs(),
  clearLogs: () => browserLogger.clearLogs(),
};

