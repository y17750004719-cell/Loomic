type LogContext = Record<string, unknown>;

function normalize(value: unknown): unknown {
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  return value;
}

function emit(
  level: "info" | "warn" | "error",
  event: string,
  context?: LogContext,
) {
  const payload = context
    ? Object.fromEntries(
        Object.entries(context).map(([key, value]) => [key, normalize(value)]),
      )
    : undefined;
  process.stderr.write(
    `${JSON.stringify({ level, event, ...(payload ? { context: payload } : {}) })}\n`,
  );
}

export const structuredLogger = {
  info: (event: string, context?: LogContext) => emit("info", event, context),
  warn: (event: string, context?: LogContext) => emit("warn", event, context),
  error: (event: string, context?: LogContext) => emit("error", event, context),
};
