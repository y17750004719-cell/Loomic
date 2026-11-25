"use client";

import { Button } from "@/components/ui/button";
import { sanitizeErrorMessage } from "@/lib/error-message";
import type { ImageModelInfo } from "@/lib/server-api";
import { imageActionAdapters } from "@/providers/addons";
import {
  type WorkflowActionSource,
  imageToolModelBindingFor,
  workflowModelActionSourceSchema,
} from "@loomic/shared";
import { useEffect, useRef, useState } from "react";
import { type ImageAction, actionLabels } from "../utils/image-action";

import { stableKey } from "../utils/sync";

const inputClass =
  "w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm";

export function ImageActionSettings({
  action,
  token,
  saved,
  inherited,
  isOverridden,
  imageModels,
  onSave,
}: {
  action: ImageAction;
  token: string;
  saved: WorkflowActionSource | undefined;
  inherited?: WorkflowActionSource | undefined;
  isOverridden?: boolean | undefined;
  imageModels: ImageModelInfo[];
  onSave: (source: WorkflowActionSource | undefined) => Promise<void>;
}) {
  const activeSource = isOverridden ? saved : (inherited ?? saved);
  const activeKey = stableKey(activeSource);
  const syncedKey = useRef(activeKey);
  const compatibleModels = imageModels.flatMap((model) => {
    const binding = imageToolModelBindingFor(model, action);
    return binding
      ? [{ ...binding, id: model.id, label: model.displayName }]
      : [];
  });
  const [choice, setChoice] = useState<
    { type: string; variant?: string } | undefined
  >(() =>
    activeSource
      ? {
          type: activeSource.type,
          ...("variant" in activeSource &&
          typeof activeSource.variant === "string"
            ? { variant: activeSource.variant }
            : {}),
        }
      : undefined,
  );
  const [addonBinding, setAddonBinding] = useState(activeSource);
  const [formVersion, setFormVersion] = useState(0);
  const [status, setStatus] = useState("");
  const [modelBinding, setModelBinding] = useState(
    () => workflowModelActionSourceSchema.safeParse(activeSource).data,
  );
  const selectedModel = compatibleModels.find(
    (model) =>
      model.connectionId === modelBinding?.connectionId &&
      model.modelId === modelBinding?.modelId,
  );
  const allVariants = imageActionAdapters.flatMap(({ sourceType, variants }) =>
    variants.map((variant) => ({ sourceType, ...variant })),
  );
  const adapter = imageActionAdapters.find(
    ({ sourceType }) => sourceType === choice?.type,
  );
  const Form = adapter?.Settings;
  const lock = useRef(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (syncedKey.current === activeKey) return;
    syncedKey.current = activeKey;
    const next = activeSource;
    setChoice(
      next
        ? {
            type: next.type,
            ...("variant" in next && typeof next.variant === "string"
              ? { variant: next.variant }
              : {}),
          }
        : undefined,
    );
    setAddonBinding(next);
    setModelBinding(workflowModelActionSourceSchema.safeParse(next).data);
    setFormVersion((version) => version + 1);
  }, [activeKey, activeSource]);
  const save = (source: WorkflowActionSource | undefined) => {
    if (lock.current) return;
    lock.current = true;
    setSaving(true);
    void onSave(source)
      .then(() => {
        const next = source ?? (isOverridden ? inherited : undefined);
        syncedKey.current = stableKey(next);
        setChoice(
          next
            ? {
                type: next.type,
                ...("variant" in next && typeof next.variant === "string"
                  ? { variant: next.variant }
                  : {}),
              }
            : undefined,
        );
        setAddonBinding(next);
        setModelBinding(workflowModelActionSourceSchema.safeParse(next).data);
        if (!source && next?.type === choice?.type)
          setFormVersion((version) => version + 1);
        setStatus(
          source
            ? "已保存绑定"
            : isOverridden
              ? "已恢复跟随全局默认"
              : "已清除绑定",
        );
      })
      .catch((error) => {
        setStatus(sanitizeErrorMessage(error, "无法保存工具来源，请重试。"));
      })
      .finally(() => {
        lock.current = false;
        setSaving(false);
      });
  };
  const renderSave = (props?: { disabled: boolean; onClick(): void }) => (
    <div className="flex items-center justify-end gap-2">
      <output className="mr-auto text-muted-foreground">{status}</output>
      {isOverridden ? (
        <Button
          variant="ghost"
          disabled={saving}
          onClick={() => save(undefined)}
        >
          跟随全局默认
        </Button>
      ) : saved ? (
        <Button
          variant="ghost"
          disabled={saving}
          onClick={() => save(undefined)}
        >
          清除配置
        </Button>
      ) : null}
      {props && (
        <Button disabled={saving || props.disabled} onClick={props.onClick}>
          保存绑定
        </Button>
      )}
    </div>
  );
  const selected =
    choice?.type === "model"
      ? "model"
      : choice?.type
        ? `${choice.type}:${choice.variant ?? "workflow"}`
        : "";
  return (
    <fieldset
      disabled={saving}
      className="grid gap-4"
      onChangeCapture={() => setStatus("")}
    >
      <label className="grid gap-1">
        来源
        <select
          className={inputClass}
          value={selected}
          onChange={(event) => {
            const [type, variant] = event.currentTarget.value.split(":");
            setChoice(
              type ? { type, ...(variant ? { variant } : {}) } : undefined,
            );
            setAddonBinding(undefined);
            setFormVersion((version) => version + 1);
          }}
        >
          <option value="">请选择</option>
          {allVariants.map(({ sourceType, value, label }) => (
            <option
              key={`${sourceType}:${value}`}
              value={`${sourceType}:${value}`}
            >
              {label}
            </option>
          ))}
          <option value="model">已接入的模型</option>
          {choice?.type && choice.type !== "model" && !adapter && (
            <option value={choice.type} disabled>
              来源不可用，请重新配置
            </option>
          )}
        </select>
      </label>
      {isOverridden !== undefined && (
        <p className="text-xs text-muted-foreground">
          {isOverridden
            ? "当前使用此画布的自定义来源（已覆盖全局默认）。"
            : inherited
              ? "当前跟随全局默认来源。"
              : "当前跟随全局默认（全局尚未配置来源）。"}
        </p>
      )}
      {choice?.type === "model" && (
        <>
          <label className="grid gap-1">
            模型连接
            <select
              className={inputClass}
              value={selectedModel?.id ?? ""}
              onChange={(event) => {
                const model = compatibleModels.find(
                  ({ id }) => id === event.currentTarget.value,
                );
                setModelBinding(
                  model
                    ? {
                        type: "model",
                        connectionId: model.connectionId,
                        modelId: model.modelId,
                      }
                    : undefined,
                );
              }}
            >
              <option value="">
                {compatibleModels.length
                  ? "请选择"
                  : `暂无支持${actionLabels[action]}的已接入模型`}
              </option>
              {compatibleModels.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.label} · {model.connectionId}
                </option>
              ))}
            </select>
          </label>
          {renderSave({
            disabled: !selectedModel,
            onClick: () => modelBinding && save(modelBinding),
          })}
        </>
      )}
      {adapter && Form && (
        <Form
          key={`${adapter.sourceType}:${formVersion}`}
          action={action}
          token={token}
          variant={choice?.variant}
          saved={
            addonBinding?.type === adapter.sourceType ? addonBinding : undefined
          }
          setVariant={(variant) =>
            setChoice({ type: adapter.sourceType, variant })
          }
          onSave={save}
          Save={renderSave}
        />
      )}
      {!adapter && choice?.type !== "model" && renderSave()}
    </fieldset>
  );
}
