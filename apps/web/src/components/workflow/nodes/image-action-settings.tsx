import { imageEraseBindingFor } from "@loomic/shared";
import { Button } from "@/components/ui/button";
import {
  FieldControl,
  inputClass,
} from "@loomic/addon-runninghub/field-control";
import {
  type Definition,
  type Field,
  isMedia,
} from "@loomic/addon-runninghub/workflow";
import type { WorkflowActionSource } from "@loomic/shared";
import { useId, useState } from "react";
import { useWorkflowCanvas } from "../workflow-context";
import { type ImageAction, actionBindingError } from "../utils/image-action";

type RunningHubSource = Extract<WorkflowActionSource, { type: "runninghub" }>;

export function ImageActionSettings({
  action,
  definitions,
  loadError,
  saved,
  onSave,
}: {
  action: ImageAction;
  definitions: Definition[] | undefined;
  loadError: boolean;
  saved: WorkflowActionSource | undefined;
  onSave: (source: WorkflowActionSource | undefined) => void;
}) {
  const id = useId();
  const { imageModels } = useWorkflowCanvas();
  const eraseModels = imageModels.flatMap((model) => {
    const binding = imageEraseBindingFor(model);
    return binding
      ? [{ ...binding, id: model.id, label: model.displayName }]
      : [];
  });
  const [kindOverride, setKind] = useState<"workflow" | "app" | "model" | "">();
  const [source, setSource] = useState(
    saved?.type === "runninghub" ? saved : undefined,
  );
  const [modelBinding, setModelBinding] = useState(
    saved?.type === "model" ? saved : undefined,
  );
  const [status, setStatus] = useState("");
  const selectedModel = eraseModels.find(
    (model) =>
      model.connectionId === modelBinding?.connectionId &&
      model.modelId === modelBinding?.modelId,
  );
  const kind =
    kindOverride ??
    (saved?.type === "model"
      ? "model"
      : source
        ? (definitions?.find((item) => item.id === source.definitionId)
            ?.sourceType ?? "workflow")
        : "");
  const options =
    definitions?.filter(
      (item) =>
        !item.archived &&
        (item.sourceType ?? "workflow") === kind &&
        item.fields.some((field) => field.kind === "image"),
    ) ?? [];
  const definition = options.find((item) => item.id === source?.definitionId);
  const imageFields =
    definition?.fields.filter((field) => field.kind === "image") ?? [];
  const error =
    definitions && source
      ? actionBindingError(action, source, definitions)
      : "";
  const map = source?.map;
  const patch = (value: Partial<RunningHubSource["map"]>) => {
    if (source) setSource({ ...source, map: { ...source.map, ...value } });
  };
  const fieldOptions = (fields: Field[]) =>
    fields.map((field) => (
      <option key={field.slotId} value={field.slotId}>
        {field.label}
      </option>
    ));
  return (
    <div className="grid gap-4" onChangeCapture={() => setStatus("")}>
      <label className="grid gap-1">
        来源
        <select
          className={inputClass}
          value={kind}
          onChange={(event) => {
            setKind(event.currentTarget.value as typeof kind);
            setSource(undefined);
          }}
        >
          <option value="">请选择</option>
          <option value="workflow">RunningHub 工作流</option>
          <option value="app">RunningHub AI 应用</option>
          {action === "erase" && <option value="model">已接入的模型</option>}
        </select>
      </label>
      {kind === "model" && action === "erase" && (
        <label className="grid gap-1">
          模型连接
          <select
            className={inputClass}
            value={selectedModel?.id ?? ""}
            onChange={(event) => {
              const model = eraseModels.find(
                (item) => item.id === event.currentTarget.value,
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
            <option value="">请选择</option>
            {eraseModels.map((model) => (
              <option key={model.id} value={model.id}>
                {model.label} · {model.connectionId}
              </option>
            ))}
          </select>
        </label>
      )}
      {(kind === "workflow" || kind === "app") && (
        <label className="grid gap-1">
          {kind === "app" ? "AI 应用" : "工作流"}
          <select
            className={inputClass}
            value={definition ? `${definition.id}:${source?.revision}` : ""}
            onChange={(event) => {
              const item = options.find(
                (option) =>
                  `${option.id}:${option.revision}` ===
                  event.currentTarget.value,
              );
              setSource(
                item
                  ? {
                      type: "runninghub",
                      definitionId: item.id,
                      revision: item.revision,
                      map: { image: "" },
                    }
                  : undefined,
              );
            }}
          >
            <option value="">
              {options.length ? "请选择" : "暂无可用定义"}
            </option>
            {options.map((item) => (
              <option key={item.id} value={`${item.id}:${item.revision}`}>
                {item.name} · v{item.revision}
              </option>
            ))}
          </select>
        </label>
      )}
      {definition && map && (
        <>
          <label className="grid gap-1">
            原图字段
            <select
              className={inputClass}
              value={map.image}
              onChange={(event) => patch({ image: event.currentTarget.value })}
            >
              <option value="">请选择</option>
              {fieldOptions(imageFields)}
            </select>
          </label>
          {action === "erase" && (
            <>
              <label className="grid gap-1">
                蒙版字段
                <select
                  className={inputClass}
                  value={map.mask ?? ""}
                  onChange={(event) =>
                    patch({ mask: event.currentTarget.value })
                  }
                >
                  <option value="">请选择</option>
                  {fieldOptions(
                    imageFields.filter((field) => field.slotId !== map.image),
                  )}
                </select>
              </label>
              <label className="grid gap-1">
                蒙版格式
                <select
                  className={inputClass}
                  value={map.maskFormat ?? ""}
                  onChange={(event) =>
                    patch({
                      maskFormat: (event.currentTarget.value ||
                        undefined) as typeof map.maskFormat,
                    })
                  }
                >
                  <option value="">请选择</option>
                  <option value="transparent-brush">白底 · 透明笔刷</option>
                  <option value="white-brush">黑底 · 白色笔刷</option>
                </select>
              </label>
            </>
          )}
          {definition.fields
            .filter((field) => !isMedia(field))
            .map((field) => (
              <FieldControl
                key={field.slotId}
                id={`${id}-${field.slotId}`}
                field={field}
                value={map.params?.[field.slotId] ?? field.defaultValue}
                set={(value) => {
                  const params = { ...map.params };
                  if (value === undefined) delete params[field.slotId];
                  else params[field.slotId] = value;
                  patch({ params });
                }}
              />
            ))}
        </>
      )}
      {kind !== "model" && (error || loadError) && (
        <p role="alert" className="text-destructive">
          {loadError ? "读取 RunningHub 来源失败。" : error}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span role="status" className="mr-auto text-muted-foreground">
          {status}
        </span>
        {saved && (
          <Button
            variant="ghost"
            onClick={() => {
              onSave(undefined);
              setSource(undefined);
              setModelBinding(undefined);
              setKind("");
              setStatus("已清除绑定");
            }}
          >
            清除配置
          </Button>
        )}
        <Button
          disabled={
            kind === "model"
              ? !selectedModel
              : !source || !definitions || !!error
          }
          onClick={() => {
            onSave(kind === "model" ? modelBinding : source);
            setStatus("已保存绑定");
          }}
        >
          保存绑定
        </Button>
      </div>
    </div>
  );
}
