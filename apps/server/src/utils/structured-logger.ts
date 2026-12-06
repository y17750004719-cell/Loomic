import { writeLogFile } from "./log-file.js";

type LogContext = Record<string, unknown>;

function normalize(value: unknown): unknown {
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  return value;
}

function emit(
  level: "debug" | "info" | "warn" | "error",
  event: string,
  context?: LogContext,
) {
  const payload = context
    ? Object.fromEntries(
        Object.entries(context).map(([key, value]) => [key, normalize(value)]),
      )
    : undefined;
  const line = `${JSON.stringify({ level, time: new Date().toISOString(), event, ...(payload ? { context: payload } : {}) })}\n`;
  process.stderr.write(line);
  writeLogFile(line);
}

export const structuredLogger = {
  debug: (event: string, context?: LogContext) => emit("debug", event, context),
  info: (event: string, context?: LogContext) => emit("info", event, context),
  warn: (event: string, context?: LogContext) => emit("warn", event, context),
  error: (event: string, context?: LogContext) => emit("error", event, context),
};
