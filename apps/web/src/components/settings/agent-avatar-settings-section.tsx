"use client";

import {
  AgentAvatarShapeGlyph,
  AgentBotAvatar,
} from "@/components/agent-bot-avatar";
import { AGENT_BOT_POSITION_STORAGE_KEY } from "@/components/canvas/agent-bot-position";
import {
  broadcastAgentBotPositionReset,
  saveGlobalAgentAvatar,
  subscribeAgentAvatarChanges,
} from "@/lib/agent-avatar-sync";
import { ApiApplicationError } from "@/lib/server-api";
import {
  AGENT_AVATAR_FACES,
  AGENT_AVATAR_GLASSES,
  AGENT_AVATAR_HATS,
  AGENT_AVATAR_MAX_SIZE,
  AGENT_AVATAR_MIN_SIZE,
  AGENT_AVATAR_SHADINGS,
  AGENT_AVATAR_TYPES,
  type AgentAvatarConfig,
  DEFAULT_AGENT_AVATAR_CONFIG,
  isDefaultAgentAvatarConfig,
} from "@loomic/shared";
import { botAvatarPalette } from "bot-avatars";
import { useCallback, useEffect, useRef, useState } from "react";
import { AgentAvatarColorPicker } from "./agent-avatar-color-picker";

const labels: Record<AgentAvatarConfig["type"], string> = {
  clover: "三叶草",
  flower: "花朵",
  triangle: "三角",
  square: "方块",
  blob: "团子",
  ghost: "幽灵",
  circle: "圆形",
  drop: "水滴",
  star: "星星",
  droid: "机器人",
  mech: "机甲",
  alien: "外星人",
  hexagon: "六边形",
  cat: "猫咪",
  cloud: "云朵",
  pill: "胶囊",
  pebble: "鹅卵石",
  puddle: "水洼",
};
const shadeLabels: Record<AgentAvatarConfig["shading"], string> = {
  fabric: "毛绒",
  plastic: "塑料",
  crisp: "描边",
  smooth: "柔和",
  flat: "扁平",
};
const hatLabels: Record<AgentAvatarConfig["hat"], string> = {
  none: "无",
  beret: "贝雷帽",
  beanie: "毛线帽",
  party: "派对帽",
  crown: "皇冠",
};
const glassesLabels: Record<AgentAvatarConfig["glasses"], string> = {
  none: "无",
  round: "圆框",
  square: "方框",
  shades: "墨镜",
};

export function AgentAvatarSettingsSection({
  initialConfig,
  accessToken,
}: {
  initialConfig: AgentAvatarConfig;
  accessToken: string;
}) {
  const [config, setConfig] = useState(initialConfig);
  const confirmed = useRef(initialConfig);
  const draft = useRef(initialConfig);
  const revision = useRef(0);
  const pending = useRef(false);
  const failed = useRef<AgentAvatarConfig | null>(null);
  const [state, setState] = useState<"default" | "working">("default");
  const [surface, setSurface] = useState<"light" | "dark">("light");
  const [saveState, setSaveState] = useState("已同步到所有画布");
  const [error, setError] = useState("");
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const pendingDebounced = useRef<{
    config: AgentAvatarConfig;
    version: number;
  } | null>(null);
  const showConfig = useCallback((next: AgentAvatarConfig) => {
    draft.current = next;
    setConfig(next);
  }, []);

  const save = useCallback(
    async (next: AgentAvatarConfig, version: number) => {
      try {
        const saved = await saveGlobalAgentAvatar(accessToken, next);
        confirmed.current = saved;
        if (version !== revision.current) return;
        showConfig(saved);
        setSaveState("已同步到所有画布");
      } catch (reason) {
        if (version !== revision.current) return;
        failed.current = next;
        showConfig(confirmed.current);
        setError(
          reason instanceof ApiApplicationError && reason.status === 400
            ? "服务拒绝了头像设置（HTTP 400）。请确认 API 服务已更新并重启后重试。"
            : reason instanceof Error
              ? reason.message
              : "保存失败，请重试。",
        );
        setSaveState("保存失败");
      } finally {
        if (version === revision.current) pending.current = false;
      }
    },
    [accessToken, showConfig],
  );

  useEffect(
    () =>
      subscribeAgentAvatarChanges({
        onAvatar: (incoming) => {
          confirmed.current = incoming;
          if (!pending.current) showConfig(incoming);
        },
      }),
    [showConfig],
  );
  useEffect(
    () => () => {
      clearTimeout(debounceTimer.current);
      const queued = pendingDebounced.current;
      pendingDebounced.current = null;
      if (queued) void save(queued.config, queued.version);
    },
    [save],
  );

  function change(next: AgentAvatarConfig, debounce = false) {
    clearTimeout(debounceTimer.current);
    pendingDebounced.current = null;
    const version = ++revision.current;
    pending.current = true;
    failed.current = null;
    showConfig(next);
    setError("");
    setSaveState("保存中…");
    if (debounce) {
      pendingDebounced.current = { config: next, version };
      debounceTimer.current = setTimeout(() => {
        pendingDebounced.current = null;
        void save(next, version);
      }, 250);
    } else {
      void save(next, version);
    }
  }

  function update<K extends keyof AgentAvatarConfig>(
    key: K,
    value: AgentAvatarConfig[K],
    debounce = false,
  ) {
    change({ ...draft.current, [key]: value }, debounce);
  }

  function resetPosition() {
    try {
      localStorage.removeItem(AGENT_BOT_POSITION_STORAGE_KEY);
    } catch {
      /* storage may be blocked */
    }
    broadcastAgentBotPositionReset();
    setSaveState("已恢复画布默认位置");
  }

  return (
    <section
      className="mt-8 border-t border-border pt-8"
      aria-labelledby="agent-avatar-heading"
    >
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="agent-avatar-heading" className="text-lg font-semibold">
            Agent 助手外观
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            修改后将同步应用到所有工作流画布。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <output aria-live="polite" className="text-sm text-muted-foreground">
            {error || saveState}
          </output>
          {error && (
            <button
              type="button"
              onClick={() => {
                if (failed.current) change(failed.current);
              }}
              className="rounded-md border px-3 py-2 text-sm"
            >
              重试
            </button>
          )}
        </div>
      </div>
      <div className="grid gap-8 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="self-start rounded-xl border border-border p-4 lg:sticky lg:top-6">
          <div
            className={`flex h-52 items-center justify-center rounded-lg ${surface === "dark" ? "bg-[#171717]" : "bg-white"}`}
          >
            <AgentBotAvatar
              config={config}
              state={state}
              size={config.size}
              surfaceTheme={surface}
              previewClickTarget
              className="pointer-events-none"
            />
          </div>
          <label className="mt-4 block text-sm">
            <span className="flex justify-between">
              <span>画布头像大小</span>
              <output translate="no" className="notranslate">
                {`${config.size}px`}
              </output>
            </span>
            <input
              type="range"
              aria-label="画布头像大小"
              min={AGENT_AVATAR_MIN_SIZE}
              max={AGENT_AVATAR_MAX_SIZE}
              step={1}
              value={config.size}
              onChange={(event) =>
                update("size", Number(event.currentTarget.value), true)
              }
              className="mt-2 w-full accent-primary"
            />
          </label>
          <div className="mt-4 flex gap-2">
            {(["default", "working"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={state === value}
                onClick={() => setState(value)}
                className="flex-1 rounded-md border px-2 py-2 text-sm aria-pressed:border-primary aria-pressed:bg-accent"
              >
                {value === "default" ? "空闲" : "工作中"}
              </button>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            {(["light", "dark"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={surface === value}
                onClick={() => setSurface(value)}
                className="flex-1 rounded-md border px-2 py-2 text-sm aria-pressed:border-primary aria-pressed:bg-accent"
              >
                {value === "light" ? "浅色画布" : "深色画布"}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={isDefaultAgentAvatarConfig(config)}
            onClick={() => change(DEFAULT_AGENT_AVATAR_CONFIG)}
            className="mt-5 w-full rounded-md border px-3 py-2 text-sm disabled:opacity-50"
          >
            恢复默认外观
          </button>
          <button
            type="button"
            onClick={resetPosition}
            className="mt-2 w-full rounded-md border px-3 py-2 text-sm"
          >
            恢复默认位置
          </button>
        </aside>
        <div className="space-y-7">
          <fieldset>
            <legend className="mb-3 text-sm font-medium">造型</legend>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {AGENT_AVATAR_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  aria-pressed={config.type === type}
                  onClick={() => update("type", type)}
                  className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-lg border p-2 text-xs aria-pressed:border-primary aria-pressed:bg-accent"
                >
                  <AgentAvatarShapeGlyph type={type} color={config.color} />
                  {labels[type]}
                </button>
              ))}
            </div>
          </fieldset>
          <ChoiceGroup
            title="材质"
            values={AGENT_AVATAR_SHADINGS}
            selected={config.shading}
            labels={shadeLabels}
            onSelect={(value) => update("shading", value)}
          />
          <fieldset>
            <legend className="mb-3 text-sm font-medium">颜色</legend>
            <AgentAvatarColorPicker
              color={config.color}
              defaultColor={botAvatarPalette[config.type]}
              onChange={(value) => update("color", value)}
              onDragChange={(value) => update("color", value, true)}
            />
          </fieldset>
          <ChoiceGroup
            title="表情"
            values={AGENT_AVATAR_FACES}
            selected={config.face}
            labels={{ eyes: "纯眼", mouth: "带嘴" }}
            onSelect={(value) => update("face", value)}
          />
          <ChoiceGroup
            title="帽子"
            values={AGENT_AVATAR_HATS}
            selected={config.hat}
            labels={hatLabels}
            onSelect={(value) => update("hat", value)}
          />
          <ChoiceGroup
            title="眼镜"
            values={AGENT_AVATAR_GLASSES}
            selected={config.glasses}
            labels={glassesLabels}
            onSelect={(value) => update("glasses", value)}
          />
        </div>
      </div>
    </section>
  );
}

function ChoiceGroup<T extends string>({
  title,
  values,
  selected,
  labels,
  onSelect,
}: {
  title: string;
  values: readonly T[];
  selected: T;
  labels: Record<T, string>;
  onSelect: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-3 text-sm font-medium">{title}</legend>
      <div className="flex flex-wrap gap-2">
        {values.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={selected === value}
            onClick={() => onSelect(value)}
            className="min-h-9 rounded-md border px-3 text-sm aria-pressed:border-primary aria-pressed:bg-accent"
          >
            {labels[value]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
