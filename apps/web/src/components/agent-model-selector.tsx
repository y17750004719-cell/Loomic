"use client";

import { useAgentModel } from "@/hooks/use-agent-model";
import {
  ModelSelect,
  type ModelSelectGroup,
  type ModelSelectOption,
} from "./ui/motif/model-select";

// Sparkle icon SVG path from design spec
const SPARKLE_ICON_PATH =
  "M7.314 1.451a5.527 5.527 0 0 0 5.519 5.242v.614a5.527 5.527 0 0 0-5.519 5.242l-.007.284h-.614l-.007-.284a5.527 5.527 0 0 0-5.519-5.242v-.614a5.527 5.527 0 0 0 5.519-5.242l.007-.284h.614zm4.31 8.125c.042.835.733 1.5 1.58 1.5v.176c-.847 0-1.538.664-1.58 1.5l-.002.081h-.176l-.002-.081a1.58 1.58 0 0 0-1.579-1.5v-.176c.846 0 1.537-.665 1.58-1.5l.001-.08h.176zM7 4.204A6.6 6.6 0 0 1 4.205 7 6.6 6.6 0 0 1 7 9.795 6.6 6.6 0 0 1 9.794 7 6.6 6.6 0 0 1 7 4.204";

export function AgentModelSelector({ compact }: { compact?: boolean } = {}) {
  const {
    activeModel,
    models,
    setModel,
    defaultModel,
    defaultModelUnavailable,
  } = useAgentModel();
  const groups = new Map<
    string,
    ModelSelectGroup & { models: ModelSelectOption[] }
  >();
  for (const model of models) {
    const id = model.connectionId ?? model.provider;
    const option = {
      id: model.id,
      name: model.name,
      meta: model.thinking?.supported ? "思考" : undefined,
      keywords: model.capabilities,
      recommended: model.id === defaultModel,
    };
    const group = groups.get(id);
    if (group) {
      group.models.push(option);
      continue;
    }
    const protocol =
      model.protocol === "responses"
        ? "Responses"
        : model.protocol === "gemini"
          ? "Gemini"
          : model.protocol;
    const provider = model.providerId ?? model.provider;
    const label =
      model.connectionId && protocol
        ? `${provider} / ${protocol}`
        : provider === "openai"
          ? "OpenAI"
          : provider === "google"
            ? "Google"
            : provider;
    groups.set(id, { id, label, provider: model, models: [option] });
  }

  return (
    <ModelSelect
      ariaLabel="Agent"
      title="Agent Model"
      groups={[...groups.values()]}
      leadingOption={{ id: "", name: "Auto (workspace default)" }}
      value={activeModel ?? ""}
      onValueChange={(value) => setModel(value || null)}
      positionerClassName="z-[9999]"
      warning={
        defaultModelUnavailable && (
          <p role="alert" className="px-3 pt-2 text-xs text-destructive">
            工作区默认模型不可用，请选择明确的模型路由。
          </p>
        )
      }
      triggerClassName={`box-border h-8 cursor-pointer justify-center gap-1 rounded-full border-[0.5px] font-inter transition-[border-color,background-color] duration-100 ease-in-out ${
        compact ? "px-2.5 @max-xs/chat-input:px-1.5" : "px-3"
      } ${
        activeModel
          ? "border-accent bg-accent/10 text-foreground hover:bg-accent/20 active:bg-accent/30"
          : "border-border bg-transparent text-foreground hover:bg-muted"
      }`}
      trigger={
        <>
          <svg
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            width="14"
            height="14"
            fill="none"
            viewBox="0 0 14 14"
            className="[&_path]:fill-current"
          >
            <path fill="currentColor" d={SPARKLE_ICON_PATH} />
          </svg>
          <span className={compact ? "text-[11px]" : "text-xs"}>Agent</span>
        </>
      }
    />
  );
}
