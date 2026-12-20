"use client";

import {
  SettingsBadge,
  SettingsCard,
} from "@/components/settings/settings-primitives";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/lib/auth-context";
import {
  type AddonSettings,
  fetchAddonSettings,
  updateAddonSettings,
} from "@/lib/provider-settings-api";
import { useEffect, useState } from "react";

export function PluginsSection() {
  const { session } = useAuth();
  const token = session?.access_token;
  const [addons, setAddons] = useState<AddonSettings[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry starts a new request with the same token.
  useEffect(() => {
    if (!token) return;
    let current = true;
    setLoading(true);
    setError(null);
    fetchAddonSettings(token)
      .then((result) => {
        if (current) setAddons(result.addons);
      })
      .catch((reason) => {
        if (current)
          setError(reason instanceof Error ? reason.message : "加载插件失败。");
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [token, retry]);

  async function toggle(addon: AddonSettings) {
    if (!token || saving) return;
    setSaving(addon.id);
    setError(null);
    setMessage("");
    try {
      const result = await updateAddonSettings(token, addon.id, !addon.enabled);
      setAddons(result.addons);
      setMessage(
        `${addon.displayName} ${addon.enabled ? "已停用" : "已启用"}。`,
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存插件设置失败。");
    } finally {
      setSaving(null);
    }
  }

  return (
    <section aria-label="扩展插件">
      <SettingsCard description="已安装插件默认启用。停用插件会移除其供应商与模型入口，已有配置会保留，排队任务会继续。">
        {error && (
          <div
            role="alert"
            className="px-5 py-4 flex flex-wrap items-center gap-3 text-sm text-destructive"
          >
            <p>{error}</p>
            {!addons && !loading && (
              <Button
                variant="outline"
                onClick={() => setRetry((value) => value + 1)}
              >
                重试
              </Button>
            )}
          </div>
        )}
        {loading ? (
          <output className="block px-5 py-4 text-sm text-muted-foreground">
            正在加载插件…
          </output>
        ) : addons?.length === 0 ? (
          <p className="px-5 py-4 text-sm text-muted-foreground">
            暂无已安装插件。
          </p>
        ) : addons ? (
          <ul className="divide-y divide-border/70">
            {addons.map((addon) => (
              <li
                key={addon.id}
                className="flex items-center justify-between gap-4 px-5 py-4"
              >
                <div className="min-w-0">
                  <h3 className="break-words text-sm font-medium">
                    {addon.displayName}
                  </h3>
                  <div className="mt-2 flex flex-wrap gap-1">
                    <SettingsBadge>
                      {addon.extensions.includes("provider")
                        ? "供应商插件"
                        : "画布插件"}
                    </SettingsBadge>
                    <SettingsBadge variant="mono">
                      v{addon.version}
                    </SettingsBadge>
                  </div>
                  <p
                    id={`plugin-${addon.id}-status`}
                    className="mt-2 text-xs text-muted-foreground"
                  >
                    {saving === addon.id
                      ? "保存中…"
                      : addon.enabled
                        ? "已启用"
                        : "已停用"}
                  </p>
                </div>
                <Switch
                  aria-label={`启用 ${addon.displayName}`}
                  checked={addon.enabled}
                  aria-describedby={`plugin-${addon.id}-status`}
                  disabled={saving !== null}
                  onCheckedChange={() => void toggle(addon)}
                />
              </li>
            ))}
          </ul>
        ) : null}
      </SettingsCard>
      <output className="mt-3 block text-sm text-muted-foreground">
        {saving ? "正在保存插件设置…" : message}
      </output>
    </section>
  );
}
