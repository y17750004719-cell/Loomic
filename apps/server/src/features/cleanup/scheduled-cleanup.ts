import type { LocalClient } from "../../database/repositories.js";
import { structuredLogger } from "../../utils/structured-logger.js";
import { createTrashService } from "./trash-service.js";

/** Run at local 02:00, and catch up after the server was offline. */
export function startCleanupJobs(client: LocalClient) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let running: Promise<void>;
  const schedule = () => {
    const next = new Date();
    next.setHours(2, 0, 0, 0);
    if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
    timer = setTimeout(() => {
      running = run();
    }, next.getTime() - Date.now());
    timer.unref();
  };
  const run = async () => {
    try {
      const result = await createTrashService(client).cleanup();
      structuredLogger.info("scheduled_cleanup_completed", result);
    } catch (error) {
      structuredLogger.error("scheduled_cleanup_failed", { error });
    } finally {
      if (!stopped) schedule();
    }
  };
  running = run();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}
