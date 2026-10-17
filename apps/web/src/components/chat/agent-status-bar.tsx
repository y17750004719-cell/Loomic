"use client";

import { motion } from "framer-motion";
import { useEffect, useState } from "react";

import type { ContentBlock } from "@loomic/shared";
import { LoomicLogoAnimated } from "../icons/loomic-logo-animated";

type AgentStatusBarProps = {
  startTime: number; // Unix timestamp (ms)
  contentBlocks: ContentBlock[];
};

export function AgentStatusBar({
  startTime,
  contentBlocks,
}: AgentStatusBarProps) {
  const [elapsed, setElapsed] = useState(0);

  // Update elapsed time every second
  useEffect(() => {
    const interval = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startTime) / 1000));
    }, 1000);
    return () => clearInterval(interval);
  }, [startTime]);

  // Determine current activity status
  const status = (() => {
    // Find last thinking block
    const lastThinking = contentBlocks
      .filter((b): b is Extract<ContentBlock, { type: "thinking" }> => b.type === "thinking")
      .pop();
    if (lastThinking) {
      return "Thinking...";
    }

    // Find running tools
    const runningTools = contentBlocks.filter(
      (b): b is Extract<ContentBlock, { type: "tool" }> =>
        b.type === "tool" && b.status === "running",
    );
    if (runningTools.length > 0) {
      const tool = runningTools[0]!; // Safe: length > 0
      return `Running ${tool.toolName}...`;
    }

    // Default fallback
    return "Waiting for Loomic...";
  })();

  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      className="mt-2 flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs text-muted-foreground"
    >
      {/* Animated logo */}
      <LoomicLogoAnimated className="h-3.5 w-3.5 text-foreground/60 flex-shrink-0" />

      {/* Elapsed time */}
      <span className="font-mono">{elapsed}s</span>

      {/* Separator */}
      <span className="text-muted-foreground/50">·</span>

      {/* Current activity */}
      <span className="truncate">{status}</span>
    </motion.div>
  );
}
