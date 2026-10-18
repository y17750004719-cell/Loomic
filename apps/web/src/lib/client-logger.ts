type LogContext = Record<string, unknown>;

function write(
  level: "debug" | "info" | "warn" | "error",
  event: string,
  context?: LogContext,
) {
  if (level === "debug" && process.env.NODE_ENV === "production") return;
  console[level](JSON.stringify({ level, event, context }));
}

export const clientLogger = {
  debug: (event: string, context?: LogContext) =>
    write("debug", event, context),
  info: (event: string, context?: LogContext) => write("info", event, context),
  warn: (event: string, context?: LogContext) => write("warn", event, context),
  error: (event: string, context?: LogContext) =>
    write("error", event, context),
};
