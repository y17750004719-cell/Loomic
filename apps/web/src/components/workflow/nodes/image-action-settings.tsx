import { Button } from "@/components/ui/button";
import { imageActionAdapters } from "@/providers/addons";
import {
  imageEraseBindingFor,
  workflowModelActionSourceSchema,
  type WorkflowActionSource,
} from "@loomic/shared";
import { useState } from "react";
import { useWorkflowCanvas } from "../workflow-context";
import type { ImageAction } from "../utils/image-action";

const inputClass =
  "w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm";

export function ImageActionSettings({
  action,
  token,
  saved,
  onSave,
}: {
  action: ImageAction;
  token: string;
  saved: WorkflowActionSource | undefined;
  onSave: (source: WorkflowActionSource | undefined) => void;
}) {
  const { imageModels } = useWorkflowCanvas();
  const eraseModels = imageModels.flatMap((model) => {
    const binding = imageEraseBindingFor(model);
    return binding
      ? [{ ...binding, id: model.id, label: model.displayName }]
      : [];
  });
  const [choice, setChoice] = useState<
    { type: string; variant?: string } | undefined
  >(() => (saved ? { type: saved.type } : undefined));
  const [formVersion, setFormVersion] = useState(0);
  const [status, setStatus] = useState("");
  const [modelBinding, setModelBinding] = useState(
    () => workflowModelActionSourceSchema.safeParse(saved).data,
  );
  const selectedModel = eraseModels.find(
    (model) =>
      model.connectionId === modelBinding?.connectionId &&
      model.modelId === modelBinding?.modelId,
  );
  const adapters = action === "repaint" ? [] : imageActionAdapters;
  const adapter = adapters.find(
    ({ sourceType }) => sourceType === choice?.type,
  );
  const Form = adapter?.Settings;
  const save = (source: WorkflowActionSource) => {
    onSave(source);
    setStatus("已保存绑定");
  };
  const renderSave = (props?: { disabled: boolean; onClick(): void }) => (
    <div className="flex items-center justify-end gap-2">
      <span role="status" className="mr-auto text-muted-foreground">
        {status}
      </span>
      {saved && (
        <Button
          variant="ghost"
          onClick={() => {
            onSave(undefined);
            setChoice(undefined);
            setModelBinding(undefined);
            setFormVersion((version) => version + 1);
            setStatus("已清除绑定");
          }}
        >
          清除配置
        </Button>
      )}
      {props && (
        <Button disabled={props.disabled} onClick={props.onClick}>
          保存绑定
        </Button>
      )}
    </div>
  );
  const selected = adapter
    ? `${adapter.sourceType}:${choice?.variant ?? adapter.variants[0]?.value}`
    : (choice?.type ?? "");
  return (
    <div className="grid gap-4" onChangeCapture={() => setStatus("")}>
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
            setFormVersion((version) => version + 1);
          }}
        >
          <option value="">请选择</option>
          {adapters.flatMap(({ sourceType, variants }) =>
            variants.map(({ value, label }) => (
              <option
                key={`${sourceType}:${value}`}
                value={`${sourceType}:${value}`}
              >
                {label}
              </option>
            )),
          )}
          {action !== "cutout" && <option value="model">已接入的模型</option>}
          {choice?.type && choice.type !== "model" && !adapter && (
            <option value={choice.type} disabled>
              来源不可用，请重新配置
            </option>
          )}
        </select>
      </label>
      {choice?.type === "model" && action !== "cutout" && (
        <>
          <label className="grid gap-1">
            模型连接
            <select
              className={inputClass}
              value={selectedModel?.id ?? ""}
              onChange={(event) => {
                const model = eraseModels.find(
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
              <option value="">请选择</option>
              {eraseModels.map((model) => (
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
      {action !== "repaint" && adapter && Form && (
        <Form
          key={`${adapter.sourceType}:${formVersion}`}
          action={action}
          token={token}
          variant={choice?.variant}
          saved={
            formVersion === 0 && saved?.type === adapter.sourceType
              ? saved
              : undefined
          }
          setVariant={(variant) =>
            setChoice({ type: adapter.sourceType, variant })
          }
          onSave={save}
          Save={renderSave}
        />
      )}
      {!adapter && choice?.type !== "model" && renderSave()}
    </div>
  );
}
