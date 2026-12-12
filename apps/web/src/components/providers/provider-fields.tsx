"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Trash2 } from "lucide-react";
import { type ComponentProps, useState } from "react";

export function ProviderModelsField(
  props: Pick<
    ComponentProps<typeof Input>,
    "aria-label" | "id" | "placeholder" | "value" | "onChange"
  >,
) {
  return (
    <details>
      <summary className="cursor-pointer rounded text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        Advanced: Edit models manually
      </summary>
      <div className="mt-2 space-y-1">
        {props.id && (
          <Label htmlFor={props.id} className="sr-only">
            Model IDs
          </Label>
        )}
        <Input {...props} className="font-mono text-xs" />
        <p className="text-xs text-muted-foreground">
          Separate model IDs with commas. Save to apply manual edits or
          clearing.
        </p>
      </div>
    </details>
  );
}

export function ProviderApiKeyField({
  id,
  value,
  keyPreview,
  clearPending,
  onChange,
  onClear,
  help,
  replaceOnFocus = false,
  clearTitle,
}: {
  id: string;
  value: string;
  keyPreview?: string | undefined;
  clearPending: boolean;
  onChange(value: string): void;
  onClear(): void;
  help: string;
  replaceOnFocus?: boolean;
  clearTitle?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const showKeyPreview =
    replaceOnFocus && keyPreview && !value && !clearPending && !focused;
  const clearLabel = replaceOnFocus
    ? "Clear API key"
    : clearPending
      ? "Keep saved API key"
      : "Clear saved API key";
  return (
    <div className="space-y-2">
      {replaceOnFocus ? (
        <Label htmlFor={id}>API Key</Label>
      ) : (
        <label htmlFor={id} className="text-sm font-medium">
          API key
        </label>
      )}
      <div className="flex gap-2">
        <Input
          id={id}
          type={showKeyPreview ? "text" : "password"}
          autoComplete="new-password"
          aria-describedby={replaceOnFocus ? `${id}-help` : undefined}
          value={showKeyPreview ? keyPreview : value}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(event) => onChange(event.target.value)}
          placeholder={
            replaceOnFocus
              ? keyPreview
                ? "Enter a replacement key"
                : "Enter API key"
              : (keyPreview ?? "sk-...")
          }
        />
        {(replaceOnFocus || keyPreview) && (
          <Button
            type="button"
            variant={
              replaceOnFocus ? "outline" : clearPending ? "secondary" : "ghost"
            }
            size={replaceOnFocus ? "icon" : "icon-sm"}
            aria-label={clearLabel}
            title={replaceOnFocus || clearTitle ? clearLabel : undefined}
            disabled={replaceOnFocus && !value && (!keyPreview || clearPending)}
            onClick={onClear}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        )}
      </div>
      <p id={`${id}-help`} className="text-xs text-muted-foreground">
        {help}
      </p>
      {replaceOnFocus && clearPending && (
        <p className="text-xs text-destructive">
          The saved key will be removed when you save.
        </p>
      )}
    </div>
  );
}
