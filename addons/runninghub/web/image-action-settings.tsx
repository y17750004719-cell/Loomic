import type { ImageActionSettingsProps } from "@loomic/addon-sdk";
import { useEffect, useId, useState } from "react";
import { imageActionDescriptor } from "../addon.js";
import {
  type Definition,
  type Field,
  type RunningHubSource,
  imageActionSourceSchema,
  isMedia,
} from "../workflow.js";
import { FieldControl, inputClass } from "./field-control.js";
import {
  bindingError,
  readImageActionCatalog,
} from "./image-action-binding.js";

export function ImageActionSettings({
  action,
  token,
  variant,
  setVariant,
  saved,
  onSave,
  Save,
}: ImageActionSettingsProps<React.ReactElement>) {
  const id = useId();
  const [definitions, setDefinitions] = useState<Definition[]>();
  const [loadError, setLoadError] = useState(false);
  const [source, setSource] = useState(
    () => imageActionSourceSchema.safeParse(saved).data,
  );
  useEffect(() => {
    let active = true;
    void readImageActionCatalog(token).then(
      ({ definitions }) => {
        if (active) setDefinitions(definitions);
      },
      () => {
        if (active) setLoadError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [token]);
  const kind =
    variant ??
    definitions?.find((item) => item.id === source?.definitionId)?.sourceType ??
    "workflow";
  useEffect(() => {
    if (variant === undefined && (definitions || loadError)) setVariant(kind);
  }, [definitions, loadError, kind, variant, setVariant]);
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
    definitions && source ? bindingError(action, source, definitions) : "";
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
    <>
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
                      type: imageActionDescriptor.sourceType,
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
      {(error || loadError || (saved && !source)) && (
        <p role="alert" className="text-destructive">
          {loadError
            ? "读取 RunningHub 来源失败。"
            : error || "来源已失效，请重新选择并绑定。"}
        </p>
      )}
      <Save
        disabled={!source || !definitions || !definition || !!error}
        onClick={() => source && onSave(source)}
      />
    </>
  );
}
