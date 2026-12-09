import type { LocalClient } from "../../../database/user.js";
import { JobCanceledError } from "../job-service.js";

export function remoteCancellation(client: LocalClient, jobId: string) {
  const { database } = client;
  const read = () => {
    const row = database.sqlite
      .prepare("SELECT data FROM background_jobs WHERE id=?")
      .get(jobId) as { data: string } | undefined;
    return row
      ? (JSON.parse(row.data) as {
          cancel_requested?: boolean;
          remote_cancel_sent?: boolean;
        })
      : undefined;
  };
  const patch = (fields: Record<string, unknown>) =>
    database.withWriteLock(() => {
      database.sqlite
        .prepare(
          "UPDATE background_jobs SET data=json_patch(data,?) WHERE id=? AND status='running'",
        )
        .run(
          JSON.stringify({ ...fields, updated_at: new Date().toISOString() }),
          jobId,
        );
    });
  const finish = async (
    status: "confirmed" | "rejected" | "local_stop",
    message: string,
  ) => {
    await patch({
      status: "canceled",
      canceled_at: new Date().toISOString(),
      remote_cancel_status: status,
      error_message: message,
    });
    throw new JobCanceledError(message);
  };
  return {
    async request(cancel: () => Promise<boolean>) {
      const state = read();
      if (!state?.cancel_requested || state.remote_cancel_sent) return;
      let accepted: boolean;
      try {
        accepted = await cancel();
      } catch {
        // Keep the persisted request pending when the remote acknowledgement is missing.
        return;
      }
      if (!accepted)
        await finish(
          "rejected",
          "远端拒绝取消，已停止本地等待，远端任务可能继续。",
        );
      await patch({ remote_cancel_sent: true });
    },
    async observe(status: string) {
      if (!read()?.cancel_requested) return;
      if (status === "canceled") await finish("confirmed", "远端已确认取消。");
      if (status === "succeeded" || status === "failed")
        await finish("rejected", "远端任务已结束，未确认取消。");
    },
    async stopWithoutConfirmation() {
      if (read()?.cancel_requested)
        await finish("local_stop", "已停止本地等待，未收到远端取消确认。");
    },
  };
}
