"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import type { ModelListResponse } from "@loomic/shared";
import { useAuth } from "../lib/auth-context";
import { fetchModels } from "../lib/server-api";

const STORAGE_KEY = "loomic:agent-model";

export type AgentModelSelection = {
  providerId?: string;
  connectionId?: string;
  protocol?: string;
  model: string;
};

type AgentModel = string | null; // null = auto (workspace default)

const LEGACY_AGENT_MODEL = "change2pro/responses:gpt-6-astra";
const CURRENT_AGENT_MODEL = "change2pro/responses:gpt-6-sol";

/** Normalize a model value restored from browser/session storage. */
export function normalizeAgentModelValue(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw) as Partial<AgentModelSelection>;
    const storedModel =
      typeof parsed.model === "string"
        ? toModelId(parsed as AgentModelSelection)
        : raw;
    return isRetiredSelection(parsed, storedModel)
      ? null
      : migrateModelId(storedModel);
  } catch {
    return isRetiredModel(raw) ? null : migrateModelId(raw);
  }
}

// Listeners for cross-component reactivity
const listeners = new Set<() => void>();
let selectionVersion = 0;
function emitChange() {
  selectionVersion++;
  for (const listener of listeners) listener();
}

// Cache parsed result -- useSyncExternalStore requires stable references
let cachedRaw: string | null | undefined;
let cachedModel: AgentModel = null;

function getSnapshot(): AgentModel {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw !== cachedRaw) {
      cachedRaw = raw;
      if (!raw) {
        cachedModel = null;
      } else {
        cachedModel = normalizeAgentModelValue(raw);
      }
    }
    return cachedModel;
  } catch {
    return null;
  }
}

function isRetiredModel(model: string): boolean {
  return model === "openai" || model.startsWith("openai:");
}

function isRetiredSelection(
  selection: Partial<AgentModelSelection>,
  model: string,
): boolean {
  return (
    (!selection.connectionId &&
      selection.providerId?.toLowerCase() === "openai") ||
    isRetiredModel(model)
  );
}

function getServerSnapshot(): AgentModel {
  return null;
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

export function useAgentModel() {
  const { session } = useAuth();
  const model = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  // Persist the one-time migration after hydration, while keeping the render
  // path side-effect free.
  useEffect(() => {
    if (model !== CURRENT_AGENT_MODEL) return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const migrated = normalizeAgentModelValue(raw);
      if (migrated && migrated !== raw) {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify(selectionFromModelId(migrated)),
        );
        cachedRaw = localStorage.getItem(STORAGE_KEY);
      }
    } catch {
      // Ignore unavailable or malformed browser storage.
    }
  }, [model]);

  const setModel = useCallback((next: AgentModel | AgentModelSelection) => {
    if (next) {
      const selection =
        typeof next === "string" ? selectionFromModelId(next) : next;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(selection));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
    emitChange();
  }, []);

  const [models, setModels] = useState<ModelListResponse["models"]>([]);
  const [catalogStatus, setCatalogStatus] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [defaultModel, setDefaultModel] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  useEffect(() => {
    void reloadToken;
    let active = true;
    fetchModels(session?.access_token)
      .then((data) => {
        const { models } = data;
        if (!active || !Array.isArray(models)) return;
        setModels(models);
        setDefaultModel(data.defaultModel ?? null);
        setCatalogStatus("ready");
        // Keep an unavailable preference intact so the user can retry or choose another route.
      })
      .catch(() => {
        if (active) setCatalogStatus("error");
      });
    return () => {
      active = false;
    };
  }, [reloadToken, session?.access_token]);

  const validateModel = useCallback(
    (value: AgentModel) => modelInCatalog(value, models),
    [models],
  );
  const activeModel = validateModel(model);

  return {
    model,
    activeModel,
    models,
    setModel,
    validateModel,
    catalogStatus,
    defaultModel,
    defaultModelUnavailable: catalogStatus === "ready" && !defaultModel,
    retryCatalog: useCallback(() => {
      setCatalogStatus("loading");
      setReloadToken((value) => value + 1);
    }, []),
  };
}

function modelInCatalog(
  value: AgentModel,
  models: ModelListResponse["models"],
) {
  if (!value) return null;
  if (models.some(({ id }) => id === value)) return value;
  if (value.includes(":")) return null;
  const matches = models.filter((entry) => entry.model === value);
  return matches.length === 1 ? (matches[0]?.id ?? null) : null;
}

function migrateModelId(model: string): string {
  if (model === LEGACY_AGENT_MODEL) return CURRENT_AGENT_MODEL;
  if (model === "gpt-6-astra") return "gpt-6-sol";
  return model;
}

function selectionFromModelId(model: string): AgentModelSelection {
  const colonIndex = model.indexOf(":");
  if (colonIndex <= 0) return { model };
  const route = model.slice(0, colonIndex);
  const slashIndex = route.indexOf("/");
  if (slashIndex <= 0) return { model };
  const providerId = route.slice(0, slashIndex);
  const connectionId = route.slice(slashIndex + 1);
  const protocol =
    connectionId === "chat-responses"
      ? "responses"
      : connectionId.includes("gemini")
        ? "gemini"
        : connectionId;
  return {
    model: model.slice(colonIndex + 1),
    providerId,
    connectionId,
    protocol,
  };
}

function toModelId(selection: AgentModelSelection): string {
  if (selection.providerId && selection.connectionId) {
    // Keep the server's legacy routes while preserving distinct custom connections.
    const route =
      selection.connectionId === "chat-responses" ||
      selection.connectionId === "chat-gemini"
        ? (selection.protocol ?? selection.connectionId)
        : selection.connectionId;
    return `${selection.providerId}/${route}:${selection.model}`;
  }
  return selection.model;
}
