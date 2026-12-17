import type { MidjourneyConnectionConfig } from "@loomic/shared";
export function MidjourneySettings({
  value = { authMode: "bearer", defaultSpeedMode: "default" },
  onChange,
}: {
  value?: MidjourneyConnectionConfig | undefined;
  onChange(value: MidjourneyConnectionConfig): void;
}) {
  return (
    <fieldset className="space-y-3">
      <legend>Midjourney（Proxy 兼容）</legend>
      <label className="block text-sm">
        鉴权方式
        <select
          aria-label="鉴权方式"
          className="ml-2 rounded border bg-card p-1"
          value={value.authMode}
          onChange={(e) =>
            onChange({
              ...value,
              authMode: e.target
                .value as MidjourneyConnectionConfig["authMode"],
            })
          }
        >
          <option value="bearer">Bearer Token</option>
          <option value="mj-api-secret">mj-api-secret</option>
        </select>
      </label>
      <label className="block text-sm">
        默认速度模式
        <select
          aria-label="默认速度模式"
          className="ml-2 rounded border bg-card p-1"
          value={value.defaultSpeedMode}
          onChange={(e) =>
            onChange({
              ...value,
              defaultSpeedMode: e.target
                .value as MidjourneyConnectionConfig["defaultSpeedMode"],
            })
          }
        >
          {["default", "fast", "relax", "turbo"].map((v) => (
            <option key={v} value={v}>
              {v === "default" ? "默认" : v}
            </option>
          ))}
        </select>
      </label>
      <p className="text-xs text-muted-foreground">
        速度路径自动映射至 /mj、/mj-fast/mj、/mj-relax/mj 或 /mj-turbo/mj。
      </p>
    </fieldset>
  );
}
