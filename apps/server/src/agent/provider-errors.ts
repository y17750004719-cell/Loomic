export function isContextOverflow(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current = error;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const record = current as {
      code?: string;
      name?: string;
      message?: string;
      cause?: unknown;
      error?: unknown;
    };
    if (record.name === "ContextBudgetError") return false;
    if (
      record.code === "context_length_exceeded" ||
      record.name === "ContextOverflowError" ||
      /maximum context length|context (?:window|length).*(?:exceed|too (?:long|large))|input token count.*exceeds|prompt is too long/i.test(
        record.message ?? "",
      )
    )
      return true;
    current = record.cause ?? record.error;
  }
  return false;
}
