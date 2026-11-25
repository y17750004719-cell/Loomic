"use client";

import type { ModelInfo, ModelListResponse } from "@loomic/shared";
import { useEffect, useState } from "react";

import { Button } from "./ui/button";
import { Label } from "./ui/label";

interface AgentSectionProps {
  defaultModel: string;
  onSave: (defaultModel: string) => Promise<void>;
  fetchModels: () => Promise<ModelListResponse>;
}

export function AgentSection({
  defaultModel: initialModel,
  onSave,
  fetchModels,
}: AgentSectionProps) {
  const [selectedModel, setSelectedModel] = useState(initialModel);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [defaultModelUnavailable, setDefaultModelUnavailable] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const hasChanges = selectedModel !== initialModel;

  useEffect(() => {
    fetchModels()
      .then((data) => {
        setModels(data.models);
        const ids = data.models.map((m: ModelInfo) => m.id);
        setDefaultModelUnavailable(!data.defaultModel);
        if (data.defaultModel && ids.includes(data.defaultModel))
          setSelectedModel(data.defaultModel);
        else
          setSelectedModel((current) => (ids.includes(current) ? current : ""));
      })
      .catch(() => setModels([]))
      .finally(() => setModelsLoading(false));
  }, [fetchModels]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedModel) return;

    setSaving(true);
    setFeedback(null);

    try {
      await onSave(selectedModel);
      setDefaultModelUnavailable(false);
      setFeedback({ type: "success", message: "Agent settings updated." });
    } catch {
      setFeedback({
        type: "error",
        message: "Failed to update settings. Please try again.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <h2 className="text-lg font-semibold mb-1">Agent</h2>
      <p className="text-sm text-muted-foreground mb-6">
        Configure the default AI model for your workspace.
      </p>

      <form onSubmit={handleSubmit} className="space-y-4 max-w-md">
        <div className="space-y-2">
          <Label htmlFor="defaultModel">Default Model</Label>
          {modelsLoading ? (
            <p className="text-sm text-muted-foreground">Loading models...</p>
          ) : (
            <select
              id="defaultModel"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {!selectedModel && (
                <option value="" disabled>
                  请选择明确的模型路由...
                </option>
              )}
              {models.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name} ({model.provider})
                </option>
              ))}
            </select>
          )}
          {defaultModelUnavailable && !modelsLoading && (
            <output className="text-sm text-destructive">
              当前工作区默认模型不可用，请选择明确的模型路由并保存。
            </output>
          )}
          <p className="text-xs text-muted-foreground">
            This model will be used for all new agent runs in your workspace.
          </p>
        </div>

        {feedback && (
          <p
            className={`text-sm ${feedback.type === "success" ? "text-success" : "text-destructive"}`}
          >
            {feedback.message}
          </p>
        )}

        <Button
          type="submit"
          disabled={saving || !hasChanges || !selectedModel}
          size="sm"
        >
          {saving ? "Saving..." : "Save"}
        </Button>
      </form>
    </div>
  );
}
