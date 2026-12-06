import { redactProviderDetail } from "../utils/error-sanitizer.js";
import { structuredLogger } from "../utils/structured-logger.js";

type ResponsesFetchOptions = {
  connectionId: string;
  fetchImpl?: typeof fetch;
  model: string;
  retry?: boolean;
  retryDelayMs?: number;
};

/** Normalize missing text annotations, with one retry before any response event. */
export function createResponsesFetch(
  options: ResponsesFetchOptions,
): typeof fetch {
  const fetchImpl = options.fetchImpl ?? fetch;
  return async (input, init) => {
    const template = input instanceof Request ? input.clone() : input;
    const signal =
      init?.signal ??
      (template instanceof Request ? template.signal : undefined);
    const canReplay =
      options.retry !== false && !(init?.body instanceof ReadableStream);
    const context = {
      model: options.model,
      protocol: "responses",
      connectionId: options.connectionId,
    };

    for (let attempt = 0; ; attempt++) {
      let response: Response | undefined;
      try {
        signal?.throwIfAborted();
        response = await fetchImpl(
          template instanceof Request ? template.clone() : template,
          init,
        );
        const requestId =
          response.headers.get("x-request-id") ??
          response.headers.get("request-id");
        const diagnostic = {
          ...context,
          attempt,
          status: response.status,
          ...(requestId ? { requestId: redactProviderDetail(requestId) } : {}),
        };
        if (!response.ok) {
          structuredLogger.warn(
            "responses_upstream_request_failed",
            diagnostic,
          );
          if (
            attempt === 0 &&
            canReplay &&
            isRetryableStatus(response.status)
          ) {
            await response.body?.cancel();
            await retryDelay(options.retryDelayMs ?? 100, signal);
            continue;
          }
          return response;
        }
        structuredLogger.info("responses_upstream_response", diagnostic);
        return await normalizeResponse(response);
      } catch (error) {
        const canRetry =
          attempt === 0 &&
          canReplay &&
          !signal?.aborted &&
          isNetworkError(error);
        structuredLogger.warn("responses_request_interrupted", {
          ...context,
          attempt,
          status: response?.status ?? null,
          requestId: redactProviderDetail(
            response?.headers.get("x-request-id") ??
              response?.headers.get("request-id") ??
              "",
          ),
          retry: canRetry,
        });
        if (!canRetry) throw error;
        await retryDelay(options.retryDelayMs ?? 100, signal);
      }
    }
  };
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

function isNetworkError(error: unknown): boolean {
  if (!(error instanceof Error) || error.name === "AbortError") return false;
  const code = (error as Error & { code?: string }).code;
  return (
    error.name === "TimeoutError" ||
    /^(ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|ENOTFOUND|EAI_AGAIN|UND_ERR_)/.test(
      code ?? "",
    ) ||
    /fetch failed|failed to fetch|socket|network|terminated|premature close/i.test(
      error.message,
    ) ||
    (error.cause !== undefined && isNetworkError(error.cause))
  );
}

async function normalizeResponse(response: Response): Promise<Response> {
  const type = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (!response.body) return response;
  if (type.includes("text/event-stream")) {
    const reader = response.body.getReader();
    const frames = normalizeSseFrames(reader);
    const prefix: string[] = [];
    // Read up to the first data event before returning the response so a
    // transport failure can retry without hiding the retry's HTTP status.
    try {
      while (true) {
        const next = await frames.next();
        if (next.done) break;
        prefix.push(next.value.text);
        if (next.value.hasData) break;
      }
    } catch (error) {
      await reader.cancel().catch(() => {});
      await frames.return();
      throw error;
    }
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const text = prefix.shift();
          if (text !== undefined) {
            controller.enqueue(encoder.encode(text));
            return;
          }
          const next = await frames.next();
          if (next.done) controller.close();
          else controller.enqueue(encoder.encode(next.value.text));
        } catch (error) {
          controller.error(error);
        }
      },
      async cancel() {
        await reader.cancel().catch(() => {});
        await frames.return();
      },
    });
    return new Response(body, responseInit(response));
  }
  if (type.includes("application/json") || type.includes("+json")) {
    return new Response(
      normalizeJson(await response.text()),
      responseInit(response),
    );
  }
  return response;
}

function responseInit(response: Response): ResponseInit {
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.delete("transfer-encoding");
  return { status: response.status, statusText: response.statusText, headers };
}

async function* normalizeSseFrames(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): AsyncGenerator<{ text: string; hasData: boolean }, void> {
  const decoder = new TextDecoder();
  let pending = "";
  let lines: string[] = [];
  let complete = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += done
        ? decoder.decode()
        : decoder.decode(value, { stream: true });
      let end = pending.search(/[\r\n]/);
      while (end >= 0) {
        if (!done && pending[end] === "\r" && end === pending.length - 1) break;
        const newline =
          pending[end] === "\r" && pending[end + 1] === "\n"
            ? "\r\n"
            : pending[end];
        const line = pending.slice(0, end);
        lines.push(`${line}${newline}`);
        pending = pending.slice(end + (newline?.length ?? 1));
        if (!line) {
          const frame = normalizeSseFrame(lines.join(""));
          yield frame;
          if (frame.failure) throw frame.failure;
          lines = [];
        }
        end = pending.search(/[\r\n]/);
      }
      if (done) {
        complete = true;
        const tail = `${lines.join("")}${pending}`;
        if (tail) {
          const frame = normalizeSseFrame(tail);
          yield frame;
          if (frame.failure) throw frame.failure;
        }
        return;
      }
    }
  } finally {
    if (!complete) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function normalizeSseFrame(frame: string): {
  text: string;
  hasData: boolean;
  failure?: Error;
} {
  const data = [...frame.matchAll(/^data(?::([^\r\n]*))?\r?$/gm)];
  if (data.length === 0) return { text: frame, hasData: false };
  const value = data
    .map((match) => (match[1] ?? "").replace(/^ /, ""))
    .join("\n");
  const normalized = normalizeJson(value);
  const failure = readFailure(value);
  if (normalized === value) return { text: frame, hasData: true, ...failure };
  let first = true;
  return {
    text: frame.replace(/^data(?::[^\r\n]*)?(?:\r\n|\r|\n|$)/gm, (line) => {
      if (!first) return "";
      first = false;
      return `data: ${normalized}${line.match(/(?:\r\n|\r|\n)$/)?.[0] ?? ""}`;
    }),
    hasData: true,
    ...failure,
  };
}

function readFailure(value: string): { failure?: Error } {
  try {
    const event = JSON.parse(value) as {
      type?: string;
      response?: { error?: { message?: string } };
    };
    if (event?.type === "response.failed") {
      return {
        failure: new Error(
          event.response?.error?.message ??
            "Responses provider returned response.failed",
        ),
      };
    }
  } catch {
    // Non-JSON provider data is passed through unchanged.
  }
  return {};
}

function normalizeJson(text: string): string {
  try {
    const value: unknown = JSON.parse(text);
    return addMissingAnnotations(value) ? JSON.stringify(value) : text;
  } catch {
    return text;
  }
}

function addMissingAnnotations(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  let changed = false;
  const record = value as Record<string, unknown>;
  if (record.type === "output_text" && !Object.hasOwn(record, "annotations")) {
    record.annotations = [];
    changed = true;
  }
  for (const child of Object.values(record)) {
    changed = addMissingAnnotations(child) || changed;
  }
  return changed;
}

async function retryDelay(
  ms: number,
  signal?: AbortSignal | null,
): Promise<void> {
  signal?.throwIfAborted();
  if (ms <= 0) return;
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
