"use client";

import { useEffect, useState } from "react";
import { connection } from "../addon.js";
import {
  type Definition,
  type Preview,
  type SourceType,
  definitionKey,
  remoteId,
  sourceLabel,
  workflowId,
} from "../workflow.js";
import { inputClass } from "./field-control.js";
import { WorkflowCards } from "./workflow-cards.js";
import { mapWorkflowFields } from "./workflow-draft.js";
import {
  type WorkflowDraft,
  WorkflowEditor,
  buttonClass,
} from "./workflow-editor.js";

export type WorkflowApi = <T>(path: string, body?: unknown) => Promise<T>;
type Props = {
  connections: readonly {
    hasKey: boolean;
    keyPreview: string;
    enabled: boolean;
  }[];
  onSave: (
    values: {
      connectionId: string;
      baseUrl: string;
      enabled: boolean;
      apiKey?: string;
      clearApiKey?: boolean;
    }[],
  ) => Promise<void>;
  request: WorkflowApi;
};

type Catalog = { definitions: Definition[] };

export function SettingsForm({ connections, onSave, request }: Props) {
  const c = connections[0];
  const [key, setKey] = useState("");
  const [definitions, setDefinitions] = useState<Definition[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<WorkflowDraft>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState<"reading" | "saving">();
  useEffect(() => {
    let current = true;
    request<Catalog>("definitions")
      .then(
        ({ definitions }) => {
          if (current) setDefinitions(definitions);
        },
        (err) => {
          if (current)
            setError(err instanceof Error ? err.message : "加载工作流失败。");
        },
      )
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [request]);

  async function action(
    phase: NonNullable<typeof busy>,
    fn: () => Promise<void>,
    done = "",
  ) {
    setBusy(phase);
    setStatus("");
    setError("");
    try {
      await fn();
      setStatus(done);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败。");
      if (
        phase === "saving" &&
        draft &&
        err &&
        typeof err === "object" &&
        "status" in err &&
        err.status === 409
      )
        setConflict(true);
      return false;
    } finally {
      setBusy(undefined);
    }
  }

  function inspect(
    source: string,
    type?: SourceType,
    previous?: WorkflowDraft,
  ) {
    return action("reading", async () => {
      const id = workflowId(source, type);
      const [preview, catalog] = await Promise.all([
        request<Preview>("preview", { source: id, sourceType: type }),
        request<Catalog>("definitions"),
      ]);
      setDefinitions(catalog.definitions);
      const saved = catalog.definitions.find(
        (item) => definitionKey(item) === definitionKey(preview),
      );
      const revision = saved?.revision ?? 0;
      const newerDefinition =
        previous &&
        (previous.revision !== revision || (!!saved?.archived && conflict));
      if (
        newerDefinition &&
        previous.dirty &&
        !window.confirm("有更新的保存版本。载入它会丢弃本次修改，确定继续？")
      )
        return;
      const base = newerDefinition ? saved : (previous ?? saved);
      const { fields, changes } = mapWorkflowFields(
        preview,
        base?.fields ?? [],
        newerDefinition ? saved : (previous?.preview ?? saved),
      );
      if (newerDefinition)
        changes.unshift("已载入当前保存的版本，请核对后重新应用本次修改。");
      setDraft({
        preview,
        revision,
        fields,
        changes,
        name:
          base?.name ?? preview.title ?? `${sourceLabel(type)} ${id.slice(-6)}`,
        dirty: !!(
          !saved ||
          saved.archived ||
          (previous?.dirty && !newerDefinition) ||
          changes.length
        ),
      });
      setConflict(false);
    });
  }

  function closeEditor() {
    if (draft?.dirty && !window.confirm("关闭后本次修改不会保存。确定关闭？"))
      return;
    setDraft(undefined);
    setConflict(false);
    setError("");
  }

  return (
    <div className="space-y-5">
      <fieldset disabled={!!busy || !!draft} className="space-y-3">
        <legend className="text-lg font-semibold">RunningHub</legend>
        <label className="block max-w-lg text-sm font-medium">
          API Key
          <input
            type="password"
            autoComplete="off"
            className={`${inputClass} mt-1`}
            placeholder={c?.keyPreview || "输入 API Key"}
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={buttonClass}
            disabled={!key && !c?.hasKey}
            onClick={() =>
              void action(
                "saving",
                async () => {
                  await onSave([
                    {
                      connectionId: connection.connectionId,
                      baseUrl: connection.baseUrl,
                      enabled: true,
                      ...(key ? { apiKey: key } : {}),
                    },
                  ]);
                  setKey("");
                },
                "连接已保存。",
              )
            }
          >
            保存并启用
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={!c?.enabled}
            onClick={() =>
              void action(
                "reading",
                async () => {
                  await request("test", {});
                },
                "连接正常。",
              )
            }
          >
            测试连接
          </button>
          {c?.hasKey && (
            <button
              type="button"
              className={buttonClass}
              onClick={() =>
                void action(
                  "saving",
                  async () => {
                    await onSave([
                      {
                        connectionId: connection.connectionId,
                        baseUrl: connection.baseUrl,
                        enabled: false,
                        clearApiKey: true,
                      },
                    ]);
                    setKey("");
                  },
                  "已清除凭证。",
                )
              }
            >
              清除凭证
            </button>
          )}
        </div>
      </fieldset>
      <WorkflowCards
        definitions={definitions}
        configured={!!(c?.enabled && c.hasKey)}
        loading={loading}
        busy={!!busy || !!draft}
        read={inspect}
        archive={(definition) => {
          if (
            !window.confirm(
              `归档「${definition.name}」？画布上的节点将无法继续运行它。`,
            )
          )
            return;
          void action(
            "saving",
            async () => {
              await request("archive", {
                id: definition.id,
                revision: definition.revision,
              });
              setDefinitions((items) =>
                items.map((item) =>
                  item.id === definition.id
                    ? { ...item, archived: true }
                    : item,
                ),
              );
            },
            `${sourceLabel(definition.sourceType)}已归档。`,
          );
        }}
      />
      {!draft && error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {status && (
        <output className="block text-sm text-muted-foreground">
          {status}
        </output>
      )}
      {draft && (
        <WorkflowEditor
          draft={draft}
          busy={busy}
          error={error}
          conflict={conflict}
          update={(patch) => setDraft({ ...draft, ...patch, dirty: true })}
          refresh={() =>
            void inspect(
              remoteId(draft.preview),
              draft.preview.sourceType,
              draft,
            )
          }
          close={closeEditor}
          save={() =>
            void action(
              "saving",
              async () => {
                const saved = await request<Definition>("definitions", {
                  ...(draft.preview.sourceType === "app"
                    ? { sourceType: "app", webappId: draft.preview.webappId }
                    : { workflowId: draft.preview.workflowId }),
                  signature: draft.preview.signature,
                  revision: draft.revision,
                  name: draft.name.trim(),
                  fields: draft.fields.map((field) => ({
                    ...field,
                    label: field.label.trim(),
                  })),
                });
                setDefinitions((items) =>
                  items.some((item) => item.id === saved.id)
                    ? items.map((item) => (item.id === saved.id ? saved : item))
                    : [...items, saved],
                );
                setDraft(undefined);
              },
              `${sourceLabel(draft.preview.sourceType)}已保存。`,
            )
          }
        />
      )}
    </div>
  );
}
