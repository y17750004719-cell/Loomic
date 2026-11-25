"use client";

import { ImageActionSettings } from "@/components/workflow/nodes/image-action-settings";
import { actionLabels } from "@/components/workflow/utils/image-action";
import { sanitizeErrorMessage } from "@/lib/error-message";
import {
  type ImageModelInfo,
  fetchImageModels,
  fetchWorkspaceSettings,
  imageActionsChannel,
  updateWorkspaceSettings,
} from "@/lib/server-api";
import { Tabs } from "@base-ui/react/tabs";
import type { WorkflowActionSource, WorkflowActions } from "@loomic/shared";
import { useEffect, useRef, useState } from "react";

const actions = ["cutout", "erase", "repaint"] as const;
type Action = (typeof actions)[number];

export function ImageToolsSection({
  token,
  action,
}: { token: string; action: string | null }) {
  const [saved, setSaved] = useState<WorkflowActions>();
  const [models, setModels] = useState<ImageModelInfo[]>([]);
  const [error, setError] = useState("");
  const queue = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchWorkspaceSettings(token), fetchImageModels()])
      .then(([{ settings }, { models }]) => {
        if (cancelled) return;
        setSaved(settings.imageActions ?? {});
        setModels(models);
      })
      .catch((error) => {
        if (!cancelled)
          setError(sanitizeErrorMessage(error, "无法加载工具来源，请重试。"));
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  function save(action: Action, source: WorkflowActionSource | undefined) {
    const next = queue.current
      .catch(() => undefined)
      .then(async () => {
        const { settings } = await fetchWorkspaceSettings(token);
        const { settings: updated } = await updateWorkspaceSettings(token, {
          imageActions: { ...settings.imageActions, [action]: source },
        });
        setSaved(updated.imageActions ?? {});
        if (typeof BroadcastChannel !== "undefined") {
          const channel = new BroadcastChannel(imageActionsChannel);
          channel.postMessage(null);
          channel.close();
        }
      });
    queue.current = next;
    return next;
  }

  const initialAction = actions.find((value) => value === action) ?? "cutout";
  return (
    <section className="grid gap-4">
      <h2 className="font-semibold">图片工具来源</h2>
      <p className="text-sm text-muted-foreground">
        配置对当前工作区的所有画布生效。
      </p>
      {error ? (
        <p role="alert">{error}</p>
      ) : !saved ? (
        <output>正在加载…</output>
      ) : (
        <Tabs.Root
          key={initialAction}
          defaultValue={initialAction}
          className="grid gap-4"
        >
          <Tabs.List
            aria-label="选择要配置的工具"
            className="flex gap-1 rounded-lg bg-muted p-1"
          >
            {actions.map((action) => (
              <Tabs.Tab
                value={action}
                key={action}
                className="rounded-md px-3 py-1.5 font-medium text-muted-foreground data-active:bg-background data-active:text-foreground data-active:shadow-sm focus-visible:outline-2 focus-visible:outline-ring"
              >
                {actionLabels[action]}
              </Tabs.Tab>
            ))}
          </Tabs.List>
          {actions.map((action) => (
            <Tabs.Panel key={action} value={action} keepMounted>
              <ImageActionSettings
                action={action}
                token={token}
                saved={saved[action]}
                imageModels={models}
                onSave={(source) => save(action, source)}
              />
            </Tabs.Panel>
          ))}
        </Tabs.Root>
      )}
    </section>
  );
}
