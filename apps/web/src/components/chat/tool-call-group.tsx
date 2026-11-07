"use client";

import type { ToolBlock } from "@loomic/shared";
import { ChevronRight, LoaderCircle, Wrench } from "lucide-react";
import React, { useId, useState } from "react";

import { ToolBlockView } from "./tool-block-view";
import { getToolConfig, isToolFailure } from "./utils";

export const ToolCallGroup = React.memo(function ToolCallGroup({
  blocks,
  accessToken,
}: { blocks: ToolBlock[]; accessToken?: string }) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const grouped = blocks.length > 1;
  const running = blocks.find(
    (block) => block.status === "running" || block.output?.jobPending === true,
  );
  const failedCount = blocks.filter(
    (block) =>
      block.status === "completed" &&
      block.output?.jobPending !== true &&
      isToolFailure(block),
  ).length;
  const statusLabel = [
    "工具调用",
    `${blocks.length} 次`,
    ...(running ? [`运行中：${getToolConfig(running.toolName).label}`] : []),
    ...(failedCount ? [`${failedCount} 次失败`] : []),
  ].join("，");

  return (
    <div className="min-w-0 max-w-full">
      {grouped && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-label={statusLabel}
          aria-expanded={expanded}
          aria-controls={detailsId}
          aria-busy={Boolean(running)}
          className="flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {running ? (
            <LoaderCircle
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 motion-safe:animate-spin"
            />
          ) : (
            <Wrench aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          )}
          <span className="min-w-0 flex-1 truncate">
            {running ? getToolConfig(running.toolName).label : "工具调用"}
          </span>
          <span className="shrink-0 tabular-nums">{blocks.length} 次</span>
          {failedCount > 0 && (
            <span className="shrink-0 text-destructive">
              {failedCount} 次失败
            </span>
          )}
          <ChevronRight
            aria-hidden="true"
            className={`h-3.5 w-3.5 shrink-0 transition-transform motion-reduce:transition-none ${expanded ? "rotate-90" : ""}`}
          />
        </button>
      )}
      <div
        id={detailsId}
        hidden={grouped && !expanded}
        className={grouped ? "ml-3 border-l border-border/60 pl-2" : undefined}
      >
        {blocks.map((block) => (
          <ToolBlockView
            key={block.toolCallId}
            block={block}
            showPreview={!grouped}
            {...(accessToken ? { accessToken } : {})}
          />
        ))}
      </div>
      {grouped &&
        blocks
          .filter(
            (block) =>
              block.toolName === "generate_image" ||
              block.toolName === "generate_video",
          )
          .map((block) => (
            <ToolBlockView
              key={`preview-${block.toolCallId}`}
              block={block}
              showSummary={false}
              {...(accessToken ? { accessToken } : {})}
            />
          ))}
    </div>
  );
});
