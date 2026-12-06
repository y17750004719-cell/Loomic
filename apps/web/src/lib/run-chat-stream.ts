import type {
  RunCreateRequest,
  StreamEvent,
  WsCommandAck,
} from "@loomic/shared";
import type { WebSocketHandle } from "../hooks/use-websocket";

export type ChatStreamResume = {
  onResume?: ((ack: WsCommandAck) => void) | undefined;
};

/** Own one run's listener and acknowledgement timer until completion or local disposal. */
export function runChatStream(
  ws: WebSocketHandle,
  request: RunCreateRequest,
  onEvent: (event: StreamEvent) => void,
  signal: AbortSignal,
  stopSignal?: AbortSignal,
  resume?: ChatStreamResume,
): Promise<"missing" | undefined> {
  return new Promise((resolve, reject) => {
    let runId = "";
    let lastSeq = 0;
    let settled = false;
    let unsubscribe = () => {};
    const finish = (error?: unknown, result?: "missing") => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      unsubscribe();
      signal.removeEventListener("abort", onAbort);
      stopSignal?.removeEventListener("abort", onStop);
      if (resume) resume.onResume = undefined;
      if (error) reject(error);
      else resolve(result);
    };
    const onAbort = () => finish(new Error("Chat changed during send"));
    const onStop = () => {
      if (runId)
        ws.cancelRun(runId, (ack) => {
          if (ack.payload.found === false) finish(undefined, "missing");
        });
    };
    const timeout = setTimeout(
      () => finish(new Error("WebSocket ack timeout — connection may be down")),
      10_000,
    );
    if (signal.aborted) {
      onAbort();
      return;
    }
    if (resume)
      resume.onResume = ({ payload }) => {
        if (!runId || settled) return;
        const terminalIds = payload.replayedTerminalRunIds;
        if (Array.isArray(terminalIds) && terminalIds.includes(runId)) return;
        if (payload.activeRunId !== runId) finish(undefined, "missing");
        else if (stopSignal?.aborted) onStop();
      };
    signal.addEventListener("abort", onAbort, { once: true });
    stopSignal?.addEventListener("abort", onStop, { once: true });
    unsubscribe = ws.onEvent((event, seq, replay) => {
      if (settled || !runId || event.runId !== runId) return;
      if (seq !== undefined) {
        if (replay && seq <= lastSeq) return;
        lastSeq = seq;
      }
      try {
        onEvent(event);
        if (event.type === "run.completed" || event.type === "run.canceled")
          finish();
        if (event.type === "run.failed") finish(new Error(event.type));
      } catch (error) {
        finish(error);
      }
    });
    try {
      ws.startRun(request, (ack) => {
        const id = ack.payload.runId;
        if (settled) {
          if (stopSignal?.aborted && typeof id === "string" && id)
            ws.cancelRun(id);
          return;
        }
        clearTimeout(timeout);
        if (typeof id !== "string" || !id) {
          finish(new Error("Run acknowledgement missing run ID"));
          return;
        }
        runId = id;
        if (stopSignal?.aborted) onStop();
      });
    } catch (error) {
      finish(error);
    }
  });
}
