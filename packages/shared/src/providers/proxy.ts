import { z } from "zod";

export const providerProxyModeSchema = z.enum(["inherit", "direct", "custom"]);
export type ProviderProxyMode = z.infer<typeof providerProxyModeSchema>;

export const providerProxyConfigSchema = z.object({
  mode: providerProxyModeSchema,
  url: z.string().optional(),
  hasAuth: z.boolean().optional(),
  displayUrl: z.string().optional(),
  clearAuth: z.boolean().optional(),
});
export type ProviderProxyConfig = z.infer<typeof providerProxyConfigSchema>;

export type GlobalOutboundProxyConfig = {
  managed: boolean;
  enabled: boolean;
  url?: string | undefined;
  hasAuth?: boolean | undefined;
  displayUrl?: string | undefined;
};

export type ProxyResolutionSource =
  | "global_setting"
  | "env_proxy"
  | "connection_custom"
  | "connection_direct"
  | "global_disabled_direct"
  | "local_direct_exempt";

export type ProviderConnectionTestCategory =
  | "ok"
  | "timeout"
  | "proxy_unreachable"
  | "auth_failed"
  | "upstream_http_error"
  | "network_error";

export type ProviderConnectionTestResult = {
  ok: boolean;
  proxySource: Exclude<ProxyResolutionSource, "local_direct_exempt">;
  effectiveProxyLabel: string;
  latencyMs: number;
  category: ProviderConnectionTestCategory;
  httpStatus?: number | undefined;
  message: string;
};

export function validateProxyUrl(raw: string): string {
  try {
    const value = raw.trim();
    if (
      [...value].some(
        (char) => char <= " " || char === "\\" || char === "\u007f",
      )
    )
      throw new Error();
    if (!/^https?:\/\//i.test(value)) throw new Error();
    const url = new URL(value);
    if (
      !url.hostname ||
      url.port === "0" ||
      url.pathname !== "/" ||
      /[?#]/.test(raw)
    )
      throw new Error();
    decodeURIComponent(url.username);
    decodeURIComponent(url.password);
    return url.href;
  } catch {
    throw new Error("请输入不含路径或查询参数的 HTTP 或 HTTPS 代理地址。");
  }
}

export function hasProxyUrlCredentials(raw: string): boolean {
  const url = new URL(raw);
  return Boolean(url.username || url.password);
}

export function stripProxyUrlCredentials(raw: string): string {
  return new URL(raw).origin;
}

export function redactProxyUrl(raw: string): string {
  const url = new URL(validateProxyUrl(raw));
  return `${url.protocol}//${url.username || url.password ? "***@" : ""}${url.host}`;
}
