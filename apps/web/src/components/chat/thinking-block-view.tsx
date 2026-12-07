"use client";

import { memo } from "react";
import { useAgentActivity } from "../ui/motif/agent-activity";
import { ThinkingBlock } from "../ui/motif/thinking-block";

export const ThinkingBlockView = memo(function ThinkingBlockView({
  thinking,
  streaming,
  collapsible,
  defaultOpen,
  startedAt,
  duration,
}: {
  thinking: string;
  streaming: boolean;
  collapsible: boolean;
  defaultOpen: boolean;
  startedAt?: number | undefined;
  duration?: number | undefined;
}) {
  const { isOpen } = useAgentActivity();
  return (
    <ThinkingBlock
      key={collapsible ? "mixed" : "single"}
      text={thinking}
      streaming={streaming}
      hideHeader={!collapsible}
      defaultOpen={defaultOpen}
      visible={isOpen}
      label="思考过程"
      startedAt={startedAt}
      duration={duration}
    />
  );
});
