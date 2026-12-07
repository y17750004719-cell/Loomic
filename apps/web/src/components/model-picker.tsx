"use client";

import { Tabs } from "@base-ui/react/tabs";
import { Check, Loader2 } from "lucide-react";
import { useState } from "react";

import type { FetchModelsResponse } from "@/lib/provider-settings-api";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Input } from "./ui/input";
import { ProviderLogo } from "./ui/motif/provider-logo";

const categories = ["chat", "image", "video"] as const;
const labels = {
  chat: "Chat Models",
  image: "Image Models",
  video: "Video Models",
};

export function ModelPicker({
  models,
  failures,
  existingModels,
  connectionId,
  saveToForm = false,
  initialCategory = "chat",
  onClose,
  onSave,
}: {
  models: FetchModelsResponse["models"];
  failures: FetchModelsResponse["failures"];
  existingModels: string[];
  connectionId?: string;
  saveToForm?: boolean;
  initialCategory?: "chat" | "image" | "video";
  onClose: () => void;
  onSave: (models: string[]) => Promise<void>;
}) {
  const [activeCategory, setActiveCategory] =
    useState<(typeof categories)[number]>(initialCategory);
  const [selected, setSelected] = useState(
    () =>
      new Set(
        existingModels.filter((model) =>
          categories.some((category) => models[category].includes(model)),
        ),
      ),
  );
  const [query, setQuery] = useState("");
  const matches = (model: string) =>
    model.toLowerCase().includes(query.trim().toLowerCase());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function selectCategory(checked: boolean) {
    setSelected((previous) => {
      const next = new Set(previous);
      for (const model of models[activeCategory].filter(matches)) {
        if (checked) next.add(model);
        else next.delete(model);
      }
      return next;
    });
  }

  async function importModels() {
    setSaving(true);
    setError(null);
    try {
      await onSave([...selected]);
      onClose();
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Failed to save models.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl"
        showCloseButton={!saving}
      >
        <DialogHeader className="pr-8">
          <DialogTitle>Select Models to Import</DialogTitle>
          <DialogDescription>
            Choose models to import.{" "}
            <strong>This will replace the current models list.</strong>
            {saveToForm && " Save the connection to apply your selection."}
          </DialogDescription>
          {connectionId && (
            <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              <ProviderLogo provider={connectionId} className="size-3.5" />
              Showing models from:{" "}
              <strong className="break-all">{connectionId}</strong>
            </p>
          )}
        </DialogHeader>
        {failures.length > 0 && (
          <output className="text-sm text-muted-foreground">
            Some connections could not be reached:{" "}
            {failures
              .map((failure) => `${failure.connectionId} (${failure.message})`)
              .join(", ")}
          </output>
        )}
        <Input
          aria-label="Search models"
          placeholder="Search models…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          disabled={saving}
        />
        <Tabs.Root
          value={activeCategory}
          onValueChange={(value) =>
            setActiveCategory(value as typeof activeCategory)
          }
        >
          <Tabs.List
            aria-label="Model categories"
            className="flex border-b border-border"
          >
            {categories.map((category) => (
              <Tabs.Tab
                key={category}
                value={category}
                disabled={saving}
                className="min-w-0 flex-1 border-b-2 border-transparent px-2 py-3 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-active:border-primary data-active:font-medium data-active:text-foreground"
              >
                {labels[category]} ({models[category].length})
              </Tabs.Tab>
            ))}
          </Tabs.List>
          {categories.map((category) => (
            <Tabs.Panel
              key={category}
              value={category}
              className="max-h-[400px] overflow-y-auto py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {models[category].filter(matches).length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No {category} models found.
                </p>
              ) : (
                models[category].filter(matches).map((model) => (
                  <label
                    key={model}
                    className={`flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors ${selected.has(model) ? "bg-accent/50" : "hover:bg-muted"}`}
                  >
                    <input
                      type="checkbox"
                      checked={selected.has(model)}
                      disabled={saving}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setSelected((previous) => {
                          const next = new Set(previous);
                          if (checked) next.add(model);
                          else next.delete(model);
                          return next;
                        });
                      }}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-primary focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    <ProviderLogo
                      model={model}
                      inferFromModel
                      fallback={null}
                      className="mt-0.5 size-4"
                    />
                    <span className="min-w-0 flex-1 break-all">{model}</span>
                    {existingModels.includes(model) && (
                      <span className="shrink-0 text-xs text-success">
                        Existing
                      </span>
                    )}
                  </label>
                ))
              )}
            </Tabs.Panel>
          ))}
        </Tabs.Root>
        <output aria-live="polite" className="text-sm text-muted-foreground">
          Selected: {selected.size} model(s)
        </output>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter className="sm:justify-between">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => selectCategory(true)}
              disabled={
                saving || models[activeCategory].filter(matches).length === 0
              }
            >
              {query.trim() ? "Select Matches" : "Select All"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => selectCategory(false)}
              disabled={
                saving || models[activeCategory].filter(matches).length === 0
              }
            >
              {query.trim() ? "Deselect Matches" : "Deselect All"}
            </Button>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={importModels}
            disabled={saving || selected.size === 0}
          >
            {saving ? (
              <Loader2
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            ) : (
              <Check aria-hidden="true" />
            )}
            {saving
              ? "Saving..."
              : `${saveToForm ? "Use Selected Models" : "Import & Save"} (${selected.size})`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
