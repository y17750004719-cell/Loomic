"use client";

import type { ImageGenerationPreference } from "@loomic/shared";
import { useCallback, useEffect, useSyncExternalStore } from "react";

const STORAGE_KEY = "loomic:image-model-preference";
const DEFAULT_MODEL = "change2pro/image-openai:gpt-image-2.5-flare";
const LEGACY_DEFAULT_MODEL = "change2pro/image-openai:gpt-image-2";
const PREVIOUS_LEGACY_DEFAULT_MODEL = "change2pro/image-openai:gpt-image-2.5";

export type ImageModelPreference = ImageGenerationPreference;

const defaultPreference: ImageModelPreference = {
  mode: "manual",
  models: [DEFAULT_MODEL],
};

// Listeners for cross-component reactivity
const listeners = new Set<() => void>();
function emitChange() {
  for (const listener of listeners) listener();
}

// Cache parsed result — useSyncExternalStore requires stable references
let cachedRaw: string | null = null;
let cachedPreference: ImageModelPreference = defaultPreference;

function getSnapshot(): ImageModelPreference {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw !== cachedRaw) {
      cachedRaw = raw;
      cachedPreference = raw
        ? normalizePreference(
            JSON.parse(raw) as Partial<ImageModelPreference> & {
              model?: string;
            },
          )
        : defaultPreference;
    }
    return cachedPreference;
  } catch {
    return defaultPreference;
  }
}

function getServerSnapshot(): ImageModelPreference {
  return defaultPreference;
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function normalizePreference(
  preference?: Partial<ImageModelPreference> & { model?: string },
): ImageModelPreference {
  if (!preference) return defaultPreference;

  const models = Array.isArray(preference.models)
    ? preference.models.filter(
        (model): model is string =>
          typeof model === "string" && model.length > 0,
      )
    : typeof preference.model === "string" && preference.model.length > 0
      ? [preference.model]
      : defaultPreference.models;

  const migratedModels = models.map((model) =>
    model === LEGACY_DEFAULT_MODEL || model === PREVIOUS_LEGACY_DEFAULT_MODEL
      ? DEFAULT_MODEL
      : model,
  );

  // 🔄 迁移：如果有多个模型，只保留第一个（单选模式）
  const finalModels = migratedModels.slice(0, 1);

  return {
    mode: preference.mode === "manual" ? "manual" : "auto",
    models: finalModels.length > 0 ? finalModels : defaultPreference.models,
  };
}

export function useImageModelPreference() {
  const preference = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  // Persist migration of old local canvas preferences after hydration.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<ImageModelPreference> & {
        model?: string;
      };
      const normalized = normalizePreference(parsed);
      if (JSON.stringify(normalized) !== raw) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
        cachedRaw = localStorage.getItem(STORAGE_KEY);
      }
    } catch {
      // Ignore unavailable or malformed browser storage.
    }
  }, []);

  const setPreference = useCallback((next: ImageModelPreference) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    emitChange();
  }, []);

  const setMode = useCallback(
    (mode: "auto" | "manual") => {
      setPreference({ ...preference, mode });
    },
    [preference, setPreference],
  );

  const toggleModel = useCallback(
    (model: string) => {
      const isSelected = preference.models.includes(model);

      if (isSelected && preference.models.length === 1) {
        return;
      }

      const models = isSelected
        ? preference.models.filter((item) => item !== model)
        : [model]; // 单选模式：直接替换，而不是追加

      setPreference({
        mode: "manual",
        models,
      });
    },
    [preference.models, setPreference],
  );

  const activeImageGenerationPreference =
    preference.mode === "manual" && preference.models.length > 0
      ? preference
      : undefined;

  return {
    preference,
    setPreference,
    setMode,
    toggleModel,
    activeImageGenerationPreference,
  };
}
