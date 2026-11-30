"use client";

import { useState } from "react";
import {
  type Definition,
  type SourceType,
  remoteId,
  sourceLabel,
} from "../workflow.js";
import { inputClass } from "./field-control.js";
import { buttonClass, primaryButtonClass } from "./workflow-editor.js";

export function WorkflowCards({
  definitions,
  configured,
  loading,
  busy,
  read,
  remove,
}: {
  definitions: Definition[];
  configured: boolean;
  loading: boolean;
  busy: boolean;
  read: (source: string, type?: SourceType) => Promise<boolean>;
  remove: (definition: Definition) => void;
}) {
  const [importType, setImportType] = useState<SourceType>();
  const [source, setSource] = useState("");
  const [reading, setReading] = useState(false);
  return (
    <div className="space-y-4">
      {!configured && (
        <p className="text-sm text-muted-foreground">
          请先保存并启用 RunningHub 连接。
        </p>
      )}
      {loading && (
        <output className="block text-sm text-muted-foreground">
          正在加载…
        </output>
      )}
      {(["workflow", "app"] as const).map((type) => {
        const title = type === "app" ? "AI 应用" : "AI 工作流";
        const items = definitions.filter(
          (definition) => (definition.sourceType ?? "workflow") === type,
        );
        return (
          <section
            key={type}
            aria-labelledby={`rh-${type}-title`}
            className="space-y-3 border-t border-border pt-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id={`rh-${type}-title`} className="font-semibold">
                {title}
              </h3>
              <button
                type="button"
                className={primaryButtonClass}
                disabled={!configured || busy || loading}
                aria-expanded={importType === type}
                onClick={() => setImportType(type)}
              >
                导入 {title}
              </button>
            </div>
            {importType === type && (
              <form
                className="space-y-2 rounded-lg border border-border bg-card p-3"
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (!source.trim() || !configured || busy) return;
                  setReading(true);
                  try {
                    if (await read(source, type)) {
                      setSource("");
                      setImportType(undefined);
                    }
                  } finally {
                    setReading(false);
                  }
                }}
              >
                <label className="grid gap-1 text-sm font-medium">
                  {title}链接或 ID
                  <input
                    className={inputClass}
                    placeholder={
                      type === "app"
                        ? "https://www.runninghub.cn/ai-detail/…"
                        : "https://www.runninghub.cn/workflow/…"
                    }
                    value={source}
                    onChange={(event) => setSource(event.target.value)}
                    disabled={busy}
                  />
                </label>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className={primaryButtonClass}
                    disabled={!source.trim() || busy || !configured}
                  >
                    {reading ? "正在读取…" : `读取${sourceLabel(type)}`}
                  </button>
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={busy}
                    onClick={() => setImportType(undefined)}
                  >
                    取消
                  </button>
                </div>
              </form>
            )}
            {!loading && items.length === 0 && (
              <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
                暂无{title}。
              </p>
            )}
            {items.map((definition) => (
              <article
                key={definition.id}
                aria-label={definition.name}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3"
              >
                <div className="min-w-0 space-y-1">
                  <h4 className="break-words text-sm font-medium">
                    {definition.name}
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    {sourceLabel(definition.sourceType)} · v
                    {definition.revision} · {definition.fields.length} 个输入
                    {definition.archived ? " · 已归档" : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {definition.archived ? (
                    <>
                      <button
                        type="button"
                        className={buttonClass}
                        disabled={busy || !configured}
                        onClick={() =>
                          void read(remoteId(definition), definition.sourceType)
                        }
                      >
                        重新导入
                      </button>
                      <button
                        type="button"
                        className={buttonClass}
                        disabled={busy}
                        onClick={() => remove(definition)}
                      >
                        删除
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className={buttonClass}
                        disabled={busy || !configured}
                        onClick={() =>
                          void read(remoteId(definition), definition.sourceType)
                        }
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        className={buttonClass}
                        disabled={busy || !configured}
                        onClick={() =>
                          void read(remoteId(definition), definition.sourceType)
                        }
                      >
                        刷新
                      </button>
                      <button
                        type="button"
                        className={buttonClass}
                        disabled={busy}
                        onClick={() => remove(definition)}
                      >
                        删除
                      </button>
                    </>
                  )}
                </div>
              </article>
            ))}
          </section>
        );
      })}
    </div>
  );
}
