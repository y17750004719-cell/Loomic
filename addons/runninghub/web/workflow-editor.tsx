"use client";

import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import {
  type Field,
  type Preview,
  type Values,
  isMedia,
  remoteId,
  sourceLabel,
} from "../workflow.js";
import { keepTabInDialog } from "./confirm-dialog.js";
import { FieldControl, inputClass } from "./field-control.js";
import { WorkflowGraph } from "./workflow-graph.js";

export const buttonClass =
  "rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-accent disabled:opacity-50";
export const primaryButtonClass =
  "rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/85 disabled:opacity-50";

export type WorkflowDraft = {
  preview: Preview;
  revision: number;
  name: string;
  fields: Field[];
  changes: string[];
  dirty: boolean;
};

function advanced(field: Field) {
  return (
    (/model|vae|sampler|loader|scheduler/i.test(field.classType) &&
      !isMedia(field)) ||
    /^(seed|steps|cfg|sampler_name|scheduler|denoise|filename_prefix|device|clip_name|vae_name|model_name|ckpt_name)$/.test(
      field.fieldName,
    )
  );
}

export function WorkflowEditor({
  draft,
  update,
  busy,
  confirmOpen,
  returnFocus,
  error,
  conflict,
  refresh,
  save,
  close,
}: {
  draft: WorkflowDraft;
  update: (patch: Partial<Pick<WorkflowDraft, "name" | "fields">>) => void;
  busy: "reading" | "saving" | undefined;
  confirmOpen: boolean;
  returnFocus: RefObject<HTMLElement | null>;
  error: string;
  conflict: boolean;
  refresh: () => void;
  save: () => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [node, setNode] = useState<string>();
  const [examples, setExamples] = useState<Values>({});
  const { preview, fields } = draft;
  const isApp = preview.sourceType === "app";
  const typeLabel = sourceLabel(preview.sourceType);
  const FieldHeading = isApp ? "div" : "label";
  useEffect(() => {
    const trigger = returnFocus.current;
    setOpen(true);
    return () => {
      if (trigger?.isConnected) trigger.focus();
    };
  }, [returnFocus]);
  useEffect(() => {
    if (
      !busy &&
      !confirmOpen &&
      !dialog.current?.contains(document.activeElement)
    )
      dialog.current?.focus();
  }, [busy, confirmOpen]);
  const nodeTitles = useMemo(
    () => new Map(preview.nodes.map(({ id, title }) => [id, title])),
    [preview.nodes],
  );
  const outgoing = useMemo(() => {
    const links = new Map<string, string[]>();
    for (const { source, target } of preview.edges) {
      const titles = links.get(source) ?? [];
      titles.push(`#${target} ${nodeTitles.get(target) ?? ""}`);
      links.set(source, titles);
    }
    return links;
  }, [preview.edges, nodeTitles]);
  const needle = query.trim().toLowerCase();
  const visible = preview.fields.filter(
    (field) =>
      (!node || field.nodeId === node) &&
      `#${field.nodeId} ${field.classType} ${field.fieldName} ${field.label} ${nodeTitles.get(field.nodeId) ?? ""} ${(outgoing.get(field.nodeId) ?? []).join(" ")}`
        .toLowerCase()
        .includes(needle),
  );
  const selected = new Map(fields.map((field) => [field.slotId, field]));
  const missingMedia = preview.fields.some(
    (field) => isMedia(field) && !selected.has(field.slotId),
  );
  const valid =
    !preview.unsupportedFields?.length &&
    draft.name.trim().length > 0 &&
    fields.every((field) => field.label.trim().length > 0);
  const selectNode = (id: string | undefined) => {
    setQuery("");
    setNode(id);
  };

  function editField(field: Field, patch: Partial<Field>) {
    update({
      fields: fields.map((item) =>
        item.slotId === field.slotId ? { ...item, ...patch } : item,
      ),
    });
  }

  function renderField(candidate: Field) {
    const field = selected.get(candidate.slotId);
    const destinations = outgoing.get(candidate.nodeId);
    return (
      <div
        key={candidate.slotId}
        className="rounded-lg border border-border bg-card p-2.5"
      >
        <FieldHeading className="flex items-start gap-2">
          {!isApp && (
            <input
              type="checkbox"
              className="mt-0.5"
              checked={!!field}
              disabled={!field && fields.length >= 128}
              onChange={(e) =>
                update({
                  fields: e.target.checked
                    ? [...fields, candidate]
                    : fields.filter((item) => item.slotId !== candidate.slotId),
                })
              }
            />
          )}
          <span className="min-w-0 break-words">
            <span className="font-medium">{candidate.label}</span>
            <span className="block text-xs text-muted-foreground">
              #{candidate.nodeId} · {candidate.classType}
              {destinations?.length ? ` → ${destinations.join("、")}` : ""}
            </span>
          </span>
        </FieldHeading>
        {field && (
          <div className="mt-2 grid gap-2 border-t border-border pt-2 sm:grid-cols-2">
            <label className="grid gap-1">
              画布名称
              <input
                className={inputClass}
                maxLength={160}
                value={field.label}
                onChange={(e) => editField(field, { label: e.target.value })}
              />
            </label>
            {!isApp &&
              (["text", "image"] as string[]).includes(candidate.kind) && (
                <label className="grid gap-1">
                  输入方式
                  <select
                    className={inputClass}
                    value={field.kind}
                    onChange={(e) => {
                      setExamples(({ [field.slotId]: _, ...rest }) => rest);
                      editField(field, {
                        kind: e.target.value as Field["kind"],
                        defaultValue: undefined,
                        required: true,
                      });
                    }}
                  >
                    {candidate.kind === "text" && (
                      <option value="text">文本</option>
                    )}
                    <option value="image">图片文件名</option>
                    <option value="image-url">图片 URL</option>
                  </select>
                </label>
              )}
            {!isMedia(field) && (
              <FieldControl
                id={`rh-default-${field.slotId}`}
                field={{ ...field, label: "默认值", required: false }}
                value={field.defaultValue}
                set={(defaultValue) => editField(field, { defaultValue })}
              />
            )}
            {!isApp && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={field.required}
                  onChange={(e) =>
                    editField(field, { required: e.target.checked })
                  }
                />
                必填
              </label>
            )}
          </div>
        )}
      </div>
    );
  }

  const normal = isApp ? visible : visible.filter((field) => !advanced(field));
  const extra = isApp ? [] : visible.filter(advanced);
  const advancedGroups = new Map<string, Field[]>();
  for (const field of extra) {
    const group = advancedGroups.get(field.nodeId) ?? [];
    group.push(field);
    advancedGroups.set(field.nodeId, group);
  }
  const fieldNodes = [...new Set(preview.fields.map(({ nodeId }) => nodeId))];
  const selectableNodes = [
    ...new Set([...preview.nodes.map(({ id }) => id), ...fieldNodes]),
  ];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/55"
      inert={confirmOpen}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: The editor must stay below the confirmation overlay, outside the native top layer. */}
      <div
        role="dialog"
        ref={dialog}
        aria-modal="true"
        aria-labelledby="rh-editor-title"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (
            event.key === "Escape" &&
            !event.defaultPrevented &&
            !busy &&
            !confirmOpen
          ) {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
          keepTabInDialog(event);
        }}
        className="flex h-[min(94dvh,960px)] w-[min(97vw,1320px)] flex-col overflow-hidden rounded-xl border border-border bg-background text-foreground shadow-2xl"
      >
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
          <h3
            id="rh-editor-title"
            className="text-base font-semibold sm:text-lg"
          >
            RunningHub {typeLabel}编辑器
          </h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass}
              disabled={!!busy}
              onClick={() => {
                selectNode(undefined);
                refresh();
              }}
            >
              {busy === "reading" ? "正在读取…" : "重新读取"}
            </button>
            <button
              type="button"
              className={primaryButtonClass}
              disabled={!!busy || !valid || conflict}
              onClick={save}
            >
              {busy === "saving" ? "正在保存…" : `保存${typeLabel}`}
            </button>
            <button
              type="button"
              className={buttonClass}
              disabled={!!busy}
              onClick={close}
            >
              关闭
            </button>
          </div>
        </header>
        {error && (
          <p
            role="alert"
            className="border-b border-border px-5 py-2 text-sm text-destructive"
          >
            {error}
          </p>
        )}
        {!!draft.changes.length && (
          <details
            className="max-h-28 overflow-auto border-b border-border px-5 py-2 text-sm"
            open
          >
            <summary className="cursor-pointer font-medium">
              {typeLabel}有变化，请核对字段
            </summary>
            <ul className="list-disc pl-5 text-muted-foreground">
              {draft.changes.map((change) => (
                <li key={change}>{change}</li>
              ))}
            </ul>
          </details>
        )}
        <div className="min-h-0 flex-1 overflow-auto md:grid md:grid-cols-[minmax(240px,1fr)_minmax(0,2fr)] md:overflow-hidden">
          <fieldset
            disabled={!!busy}
            className="min-h-0 space-y-4 border-b border-border p-4 text-sm md:overflow-auto md:border-r md:border-b-0"
          >
            <label className="grid gap-1 font-medium">
              {typeLabel}名称
              <input
                className={inputClass}
                maxLength={160}
                value={draft.name}
                onChange={(e) => update({ name: e.target.value })}
              />
            </label>
            <section className="space-y-3 rounded-xl border border-border bg-card p-3">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <h4 className="font-semibold">画布表单预览</h4>
                <span className="text-xs text-muted-foreground">
                  {fields.length} 个输入
                </span>
              </div>
              {fields.length === 0 && (
                <p className="text-muted-foreground">
                  勾选要在画布上填写的字段。
                </p>
              )}
              {fields.map((field) => (
                <FieldControl
                  key={field.slotId}
                  id={`rh-preview-${field.slotId}`}
                  field={field}
                  mediaHint="在画布上选择素材或接线"
                  value={examples[field.slotId] ?? field.defaultValue}
                  set={(value) =>
                    setExamples((previous) => {
                      const next = { ...previous };
                      if (value === undefined) delete next[field.slotId];
                      else next[field.slotId] = value;
                      return next;
                    })
                  }
                />
              ))}
            </section>
            <p className="text-xs text-muted-foreground">
              预览中的示例值只用于查看效果。
              {!isApp && "未选中的字段沿用远端工作流的值。"}
            </p>
            {missingMedia && (
              <p className="rounded-md border border-border bg-muted p-2 text-xs">
                未选中的图片输入会使用远端素材。如果素材不可用，该工作流可能无法运行。
              </p>
            )}
            {fields.length >= 128 && (
              <p className="text-xs text-muted-foreground">
                最多可选择 128 个字段。
              </p>
            )}
          </fieldset>
          <div
            className={
              isApp
                ? "min-h-0 min-w-0 md:overflow-auto"
                : "grid min-h-0 min-w-0 grid-rows-[240px_auto] md:grid-rows-[minmax(180px,1fr)_minmax(0,1fr)]"
            }
          >
            {!isApp && (
              <div className="relative min-h-0 border-b border-border bg-muted/40">
                {open && (
                  <WorkflowGraph
                    key={preview.signature}
                    preview={preview}
                    selected={node}
                    select={selectNode}
                  />
                )}
              </div>
            )}
            <fieldset
              disabled={!!busy}
              className="min-h-0 min-w-0 space-y-2 p-4 text-sm md:overflow-auto"
            >
              <div className="flex flex-wrap items-center gap-2">
                <label className="min-w-40 flex-1">
                  节点
                  <select
                    className={inputClass}
                    value={node ?? ""}
                    onChange={(e) => selectNode(e.target.value || undefined)}
                  >
                    <option value="">全部节点</option>
                    {selectableNodes.map((id) => (
                      <option key={id} value={id}>
                        #{id}{" "}
                        {nodeTitles.get(id) ??
                          preview.fields.find((field) => field.nodeId === id)
                            ?.classType}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="min-w-40 flex-1">
                  搜索字段
                  <input
                    type="search"
                    className={inputClass}
                    placeholder="名称、节点编号或类型"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              </div>
              {visible.length === 0 && (
                <p className="py-2 text-muted-foreground">
                  {preview.fields.length
                    ? "没有匹配的字段。"
                    : `此${typeLabel}没有可映射的输入。`}
                </p>
              )}
              {!!preview.unsupportedFields?.length && (
                <ul role="alert" className="list-disc pl-5 text-destructive">
                  {preview.unsupportedFields.map((reason, index) => (
                    <li key={`${index}-${reason}`}>{reason}</li>
                  ))}
                </ul>
              )}
              {normal.map(renderField)}
              {extra.length > 0 && (
                <details open={node || needle ? true : undefined}>
                  <summary className="cursor-pointer py-2 font-medium">
                    高级参数 ({extra.length})
                  </summary>
                  <div className="space-y-2">
                    {[...advancedGroups].map(([id, group]) => (
                      <details
                        key={id}
                        open={node || needle ? true : undefined}
                      >
                        <summary className="cursor-pointer py-1 text-muted-foreground">
                          #{id} {nodeTitles.get(id) ?? group[0]?.classType}
                        </summary>
                        <div className="space-y-2">
                          {group.map(renderField)}
                        </div>
                      </details>
                    ))}
                  </div>
                </details>
              )}
            </fieldset>
          </div>
        </div>
      </div>
    </div>
  );
}
