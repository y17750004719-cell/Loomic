"use client";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import {
  type ProviderConnectionTestResult,
  type ProviderSettingsConnection,
  testProviderConnection,
} from "@/lib/provider-settings-api";
import { useEffect, useState } from "react";

type ProxyValue = {
  mode: "inherit" | "direct" | "custom";
  url?: string | undefined;
  hasAuth?: boolean | undefined;
  displayUrl?: string | undefined;
  clearAuth?: boolean | undefined;
};
type ProxyConnection = {
  connectionId: string;
  providerId: string;
  protocol: string;
  baseUrl: string;
  midjourneyConfig?: ProviderSettingsConnection["midjourneyConfig"];
  proxy?: ProxyValue | undefined;
  apiKey?: string | undefined;
};

export function ProviderProxyFields({
  connection,
  onChange,
  isNewConnection = false,
}: {
  connection: ProxyConnection;
  isNewConnection?: boolean;
  onChange(proxy: ProxyValue): void;
}) {
  const { session } = useAuth();
  const [draft, setDraft] = useState(connection.proxy?.url ?? "");
  const [result, setResult] = useState<ProviderConnectionTestResult>();
  const [busy, setBusy] = useState(false);
  const mode = connection.proxy?.mode ?? "inherit";
  useEffect(
    () => setDraft(connection.proxy?.url ?? ""),
    [connection.proxy?.url],
  );
  return (
    <fieldset className="space-y-2 rounded-lg border p-3">
      <legend>出站代理</legend>
      <select
        aria-label="连接代理策略"
        value={mode}
        onChange={(event) =>
          onChange({
            mode: event.target.value as "inherit" | "direct" | "custom",
          })
        }
      >
        <option value="inherit">跟随全局</option>
        <option value="direct">强制直连</option>
        <option value="custom">单独代理</option>
      </select>
      {mode === "custom" && (
        <>
          <input
            aria-label="单独代理地址"
            value={draft}
            placeholder={
              connection.proxy?.displayUrl ?? "http://127.0.0.1:7897"
            }
            onChange={(event) => {
              const url = event.target.value;
              setDraft(url);
              onChange({ mode: "custom", url });
            }}
          />
          {connection.proxy?.hasAuth && (
            <label>
              <input
                type="checkbox"
                checked={connection.proxy.clearAuth ?? false}
                onChange={(event) =>
                  onChange({
                    ...(connection.proxy ?? { mode: "custom" }),
                    clearAuth: event.target.checked,
                  })
                }
              />
              清除已保存代理凭据
            </label>
          )}
        </>
      )}
      <Button
        type="button"
        variant="outline"
        disabled={!session?.access_token || busy}
        onClick={async () => {
          if (!session?.access_token) return;
          setBusy(true);
          setResult(undefined);
          try {
            setResult(
              await testProviderConnection(session.access_token, {
                connectionId: connection.connectionId,
                providerId: connection.providerId,
                newProvider: isNewConnection,
                protocol: connection.protocol,
                baseUrl: connection.baseUrl,
                ...(connection.midjourneyConfig
                  ? { midjourneyConfig: connection.midjourneyConfig }
                  : {}),
                ...(connection.apiKey ? { apiKey: connection.apiKey } : {}),
                proxy: {
                  mode,
                  ...(draft ? { url: draft } : {}),
                  ...(connection.proxy?.clearAuth ? { clearAuth: true } : {}),
                },
              }),
            );
          } catch (error) {
            setResult({
              ok: false,
              category: "network_error",
              proxySource: "global_disabled_direct",
              effectiveProxyLabel: "",
              latencyMs: 0,
              message:
                error instanceof Error ? error.message : "连接诊断失败。",
            });
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "测试中…" : "测试连接"}
      </Button>
      {result && (
        <output aria-live="polite" className="block text-sm">
          {result.message} {result.effectiveProxyLabel}{" "}
          <span translate="no" className="notranslate tabular-nums">
            {result.latencyMs} ms
          </span>
        </output>
      )}
    </fieldset>
  );
}

export function GlobalProxyCard({
  value,
  onSave,
}: {
  value: {
    managed?: boolean | undefined;
    enabled: boolean;
    url?: string | undefined;
    hasAuth?: boolean | undefined;
    envProxyLabel?: string | undefined;
  };
  onSave(value: {
    enabled: boolean;
    url?: string;
    clearAuth?: boolean;
  }): Promise<void>;
}) {
  const [enabled, setEnabled] = useState(value.enabled);
  const [url, setUrl] = useState(value.hasAuth ? "" : (value.url ?? ""));
  const [clearAuth, setClearAuth] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setEnabled(value.enabled);
    setUrl(value.hasAuth ? "" : (value.url ?? ""));
    setClearAuth(false);
  }, [value.enabled, value.hasAuth, value.url]);
  return (
    <section
      className="mb-6 space-y-3 rounded-xl border border-border bg-card p-4"
      aria-label="全局出站代理"
    >
      <h2 className="font-semibold">全局出站代理</h2>
      <label className="flex items-center gap-2">
        <input
          role="switch"
          aria-checked={enabled}
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
        启用全局代理
      </label>
      <input
        aria-label="全局代理地址"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder={
          value.hasAuth ? "http://***@127.0.0.1:7897" : "http://127.0.0.1:7897"
        }
      />
      {value.hasAuth && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={clearAuth}
            onChange={(event) => setClearAuth(event.target.checked)}
          />
          清除已保存代理凭据
        </label>
      )}
      {value.envProxyLabel && !value.managed && (
        <p>
          检测到进程环境变量代理 {value.envProxyLabel}，保存后由此设置接管。
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        访问 Loomic 本地服务与素材始终强制直连。
      </p>
      <Button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onSave({
              enabled,
              ...(url ? { url } : {}),
              ...(clearAuth ? { clearAuth: true } : {}),
            });
          } finally {
            setBusy(false);
          }
        }}
      >
        保存代理设置
      </Button>
    </section>
  );
}
