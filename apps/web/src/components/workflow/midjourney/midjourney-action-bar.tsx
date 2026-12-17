import { Button } from "@/components/ui/button";
import {
  type MjButton,
  classifyMjButton,
  workflowMidjourneyOutput,
} from "@loomic/shared";
import { useState } from "react";
import { useMidjourneyActions } from "../hooks/use-midjourney-actions";
import type { WorkflowNode } from "../types";
import { MidjourneyRemixDialog } from "./midjourney-remix-dialog";
export function MidjourneyActionBar({
  node,
  position,
  onEdit,
}: {
  node: Pick<WorkflowNode, "id" | "data">;
  position: { x: number; y: number };
  onEdit?(): void;
}) {
  const [remix, setRemix] = useState<MjButton>();
  const actions = useMidjourneyActions(node);
  const result = workflowMidjourneyOutput(node.data)?.result;
  if (!result) return null;
  return (
    <div
      data-mj-action-bar
      className="nodrag nopan nowheel pointer-events-auto absolute w-[450px] rounded-xl border bg-card/95 p-2 shadow-card backdrop-blur-lg"
      style={{
        left: position.x,
        top: position.y,
        transform: "translateX(-50%)",
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="flex flex-wrap gap-1">
        {result.buttons
          .filter((b) => classifyMjButton(b).supported)
          .map((b) => (
            <span key={b.customId} className="inline-flex gap-0.5">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void actions.action(b)}
              >
                {b.emoji} {b.label}
              </Button>
              {classifyMjButton(b).remix && (
                <Button
                  aria-label={`${b.label} 改词重绘`}
                  size="sm"
                  variant="ghost"
                  onClick={() => setRemix(b)}
                >
                  改词
                </Button>
              )}
            </span>
          ))}
      </div>
      <div className="mt-2 flex items-center gap-2 text-xs">
        {onEdit && (
          <Button variant="ghost" size="sm" onClick={onEdit}>
            编辑提示词
          </Button>
        )}
        {result.seed === undefined ? (
          <Button variant="ghost" size="sm" onClick={() => void actions.seed()}>
            获取 Seed
          </Button>
        ) : (
          <>
            <output translate="no" className="notranslate">
              {result.seed}
            </output>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                void navigator.clipboard
                  .writeText(String(result.seed))
                  .catch(() => actions.setError("Seed 复制失败。"))
              }
            >
              复制 Seed
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => actions.fillSeed(result.seed ?? 0)}
            >
              回填到生成节点
            </Button>
          </>
        )}
      </div>
      {actions.error && (
        <p role="alert" className="text-xs text-destructive">
          {actions.error}
        </p>
      )}
      {remix && (
        <MidjourneyRemixDialog
          prompt={result.finalPrompt}
          onClose={() => setRemix(undefined)}
          onSubmit={(prompt) => {
            void actions.action(remix, prompt);
            setRemix(undefined);
          }}
        />
      )}
    </div>
  );
}
