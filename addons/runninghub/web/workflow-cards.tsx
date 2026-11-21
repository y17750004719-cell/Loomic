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
  archive,
}: {
  definitions: Definition[];
  configured: boolean;
  loading: boolean;
  busy: boolean;
  read: (source: string, type?: SourceType) => Promise<boolean>;
  archive: (definition: Definition) => void;
}) {
  const [importing, setImporting] = useState(false);
  const [source, setSource] = useState("");
  const [type, setType] = useState<SourceType>("workflow");
  const [reading, setReading] = useState(false);
  return (
    <section
      aria-labelledby="rh-library-title"
      className="space-y-3 border-t border-border pt-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="rh-library-title" className="font-semibold">
          工作流与 AI 应用
        </h3>
        <button
          type="button"
          className={primaryButtonClass}
          disabled={!configured || busy || loading}
          onClick={() => setImporting(true)}
        >
          导入
        </button>
      </div>
      {!configured && (
        <p className="text-sm text-muted-foreground">
          请先保存并启用 RunningHub 连接。
        </p>
      )}
      {importing && (
        <form
          className="space-y-2 rounded-lg border border-border bg-card p-3"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!source.trim() || !configured || busy) return;
            setReading(true);
            try {
              if (await read(source, type)) {
                setSource("");
                setImporting(false);
              }
            } finally {
              setReading(false);
            }
          }}
        >
          <label className="grid gap-1 text-sm font-medium">
            来源
            <select
              className={inputClass}
              value={type}
              disabled={busy}
              onChange={(event) =>
                setType(event.target.value === "app" ? "app" : "workflow")
              }
            >
              <option value="workflow">工作流</option>
              <option value="app">AI 应用</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            {sourceLabel(type)}链接或 ID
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
              onClick={() => setImporting(false)}
            >
              取消
            </button>
          </div>
        </form>
      )}
      {loading ? (
        <output className="block text-sm text-muted-foreground">
          正在加载…
        </output>
      ) : (
        definitions.length === 0 && (
          <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
            导入工作流或 AI 应用后，可以在画布上运行。
          </p>
        )
      )}
      {definitions.map((definition) => (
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
              {sourceLabel(definition.sourceType)} · v{definition.revision} ·{" "}
              {definition.fields.length} 个输入
              {definition.archived ? " · 已归档" : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {definition.archived ? (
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
                  onClick={() => archive(definition)}
                >
                  归档
                </button>
              </>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}
