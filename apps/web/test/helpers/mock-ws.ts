import type { WebSocketHandle } from "@/hooks/use-websocket";
import { vi } from "vitest";

export function createTestWebSocket(
  overrides: Partial<WebSocketHandle> = {},
): WebSocketHandle {
  return {
    connected: true,
    startRun: vi.fn((_payload, ack) => {
      ack?.({
        type: "command.ack",
        action: "agent.run",
        payload: { runId: "run_123" },
      });
    }),
    cancelRun: vi.fn(),
    onEvent: vi.fn(() => () => {}),
    registerRPC: vi.fn(() => () => {}),
    resumeCanvas: vi.fn(),
    ...overrides,
  };
}
