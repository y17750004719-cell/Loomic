import type { RunCreateRequest, StreamEvent } from "@loomic/shared";
import type { WebSocketHandle } from "../hooks/use-websocket";

/** Own one run's listener and acknowledgement timer until completion or local disposal. */
export function runChatStream(
  ws: WebSocketHandle,
  request: RunCreateRequest,
  onEvent: (event: StreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let runId = "";
    let settled = false;
    let unsubscribe = () => {};
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      unsubscribe();
      signal.removeEventListener("abort", onAbort);
      if (error) reject(error);
      else resolve();
    };
    const onAbort = () => finish(new Error("Chat changed during send"));
    const timeout = setTimeout(
      () => finish(new Error("WebSocket ack timeout — connection may be down")),
      10_000,
    );
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
    unsubscribe = ws.onEvent((event) => {
      if (settled || !runId || event.runId !== runId) return;
      try {
        onEvent(event);
        if (event.type === "run.completed") finish();
        if (event.type === "run.failed" || event.type === "run.canceled")
          finish(new Error(event.type));
      } catch (error) {
        finish(error);
      }
    });
    try {
      ws.startRun(request, (ack) => {
        if (settled) return;
        clearTimeout(timeout);
        const id = ack.payload.runId;
        if (typeof id !== "string" || !id) {
          finish(new Error("Run acknowledgement missing run ID"));
          return;
        }
        runId = id;
      });
    } catch (error) {
      finish(error);
    }
  });
}
