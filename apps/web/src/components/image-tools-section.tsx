"use client";

import { ImageActionSettings } from "@/components/workflow/nodes/image-action-settings";
import { actionLabels } from "@/components/workflow/utils/image-action";
import { sanitizeErrorMessage } from "@/lib/error-message";
import { saveGlobalImageAction } from "@/lib/save-image-action";
import {
  type ImageModelInfo,
  fetchImageModels,
  fetchWorkspaceSettings,
  imageActionsChannel,
} from "@/lib/server-api";
import { Tabs } from "@base-ui/react/tabs";
import type { WorkflowActionSource, WorkflowActions } from "@loomic/shared";
import { useEffect, useRef, useState } from "react";

const actions = [
  "cutout",
  "erase",
  "repaint",
  "expand",
  "upscale",
  "decompose",
] as const;
type Action = (typeof actions)[number];

export function ImageToolsSection({
  token,
  action,
}: { token: string; action: string | null }) {
  const [saved, setSaved] = useState<WorkflowActions>();
  const [models, setModels] = useState<ImageModelInfo[]>([]);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  useEffect(() => {
    let cancelled = false;
    void fetchImageModels(true)
      .then(({ models }) => {
        if (!cancelled) setModels(models);
      })
      .catch((error) => {
        if (!cancelled)
          setError(sanitizeErrorMessage(error, "无法加载工具来源，请重试。"));
      });
    const refresh = () => {
      const request = ++sequence.current;
      void fetchWorkspaceSettings(token)
        .then(({ settings }) => {
          if (sequence.current === request)
            setSaved(settings.imageActions ?? {});
        })
        .catch((error) => {
          if (sequence.current === request)
            setError(sanitizeErrorMessage(error, "无法加载工具来源，请重试。"));
        });
    };
    refresh();
    const channel =
      typeof BroadcastChannel === "undefined"
        ? undefined
        : new BroadcastChannel(imageActionsChannel);
    channel?.addEventListener("message", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      cancelled = true;
      sequence.current++;
      channel?.close();
      window.removeEventListener("focus", refresh);
    };
  }, [token]);

  async function save(
    action: Action,
    source: WorkflowActionSource | undefined,
  ) {
    const updated = await saveGlobalImageAction(token, action, source);
    sequence.current++;
    setSaved(updated);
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
