import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { initializeLogsExporter } from "@/lib/logs-exporter";

initializeLogsExporter();

export async function POST(request: NextRequest) {
  try {
    const logsPayload = await request.json();

    if (!Array.isArray(logsPayload)) {
      return NextResponse.json({ error: "Invalid logs payload" }, { status: 400 });
    }

    for (const logEntry of logsPayload) {
      const { level, message, context, error } = logEntry;
      const enrichedContext = {
        ...context,
        source: "browser",
        userAgent: request.headers.get("user-agent"),
        referer: request.headers.get("referer"),
      };

      switch (level) {
        case "debug":
          logger.debug(message, enrichedContext);
          break;
        case "info":
          logger.info(message, enrichedContext);
          break;
        case "warn":
          logger.warn(message, enrichedContext);
          break;
        case "error": {
          let errorInstance: Error | undefined;
          if (error) {
            errorInstance = new Error(error.message);
            errorInstance.name = error.name;
            if (error.stack) {
              errorInstance.stack = error.stack;
            }
          }
          logger.error(message, errorInstance, enrichedContext);
          break;
        }
        default:
          logger.info(message, enrichedContext);
      }
    }

    return NextResponse.json({
      success: true,
      processed: logsPayload.length,
    });
  } catch (error) {
    logger.error("Failed to process browser logs", error as Error);
    return NextResponse.json({ error: "Failed to process logs" }, { status: 500 });
  }
}

