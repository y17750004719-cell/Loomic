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
        高级选项：手动编辑模型
      </summary>
      <div className="mt-2 space-y-1">
        {props.id && (
          <Label htmlFor={props.id} className="sr-only">
            模型 ID
          </Label>
        )}
        <Input {...props} className="font-mono text-xs" />
        <p className="text-xs text-muted-foreground">
          用逗号分隔模型 ID。保存后应用手动更改。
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
    ? "清除 API 密钥"
    : clearPending
      ? "保留已保存的 API 密钥"
      : "清除已保存的 API 密钥";
  return (
    <div className="space-y-2">
      {replaceOnFocus ? (
        <Label htmlFor={id}>API 密钥</Label>
      ) : (
        <label htmlFor={id} className="text-sm font-medium">
          API 密钥
        </label>
      )}
      <div className="flex gap-2">
        <Input
          id={id}
          type={showKeyPreview ? "text" : "password"}
          autoComplete="new-password"
          name={`${id}-api-key`}
          spellCheck={false}
          data-1p-ignore
          data-lpignore="true"
          aria-describedby={replaceOnFocus ? `${id}-help` : undefined}
          value={showKeyPreview ? keyPreview : value}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(event) => onChange(event.target.value)}
          placeholder={
            replaceOnFocus
              ? keyPreview
                ? "输入新的密钥"
                : "输入 API 密钥"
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
        <p className="text-xs text-destructive">保存时将移除已保存的密钥。</p>
      )}
    </div>
  );
}
