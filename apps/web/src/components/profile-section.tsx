"use client";

import { useState } from "react";

import { SettingsCard, SettingsRow } from "./settings/settings-primitives";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

interface ProfileSectionProps {
  displayName: string;
  email: string;
  onSave: (displayName: string) => Promise<void>;
}

export function ProfileSection({
  displayName: initialName,
  email,
  onSave,
}: ProfileSectionProps) {
  const [displayName, setDisplayName] = useState(initialName);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const hasChanges = displayName.trim() !== initialName;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed) return;

    setSaving(true);
    setFeedback(null);

    try {
      await onSave(trimmed);
      setFeedback({ type: "success", message: "个人资料已更新。" });
    } catch {
      setFeedback({
        type: "error",
        message: "更新个人资料失败，请重试。",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsCard title="账户信息">
      <form onSubmit={handleSubmit} className="divide-y divide-border/70">
        <SettingsRow
          title="显示名称"
          description="在工作区与协作界面中展示的名称。"
        >
          <Input
            aria-label="显示名称"
            className="sm:w-72"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="输入你的名称"
          />
        </SettingsRow>
        <SettingsRow title="邮箱地址" description="登录邮箱暂不支持在此修改。">
          <Input
            aria-label="邮箱地址"
            value={email}
            readOnly
            disabled
            className="sm:w-72"
          />
        </SettingsRow>
        <div className="flex items-center justify-between gap-3 bg-muted/20 px-5 py-3">
          <output
            className={
              feedback?.type === "error"
                ? "text-sm text-destructive"
                : "text-sm text-success"
            }
          >
            {feedback?.message}
          </output>
          <Button type="submit" disabled={saving || !hasChanges} size="sm">
            {saving ? "保存中…" : "保存更改"}
          </Button>
        </div>
      </form>
    </SettingsCard>
  );
}
