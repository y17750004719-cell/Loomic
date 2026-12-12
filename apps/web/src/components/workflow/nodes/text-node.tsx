import { MarkdownRenderer } from "@/components/chat/markdown-renderer";
import { GenerationOverlay } from "@/components/ui/motif/generation-overlay";
import type { NodeProps } from "@xyflow/react";
import { AlignLeft } from "lucide-react";
import { type KeyboardEvent, useLayoutEffect, useRef } from "react";
import { useNodeAuthoritativeSize } from "../hooks/use-sync-node-handle-internals";
import type { WorkflowNode } from "../types";
import { useWorkflowCanvas } from "../workflow-context";
import {
  WorkflowNodeFrame,
  WorkflowNodeResizer,
  WorkflowPort,
} from "./workflow-node-frame";
import { WorkflowNodeLabel } from "./workflow-node-label";

export const textNodeSize = { width: 320, height: 220 };

function isComposing(event: KeyboardEvent, composing: boolean) {
  return composing || event.nativeEvent.isComposing || event.keyCode === 229;
}

export function TextNode({
  id,
  data,
  selected,
  width,
  height,
  isConnectable,
}: NodeProps<WorkflowNode>) {
  const {
    editingTextNodeId,
    setEditingTextNodeId,
    updateTextNodeContent,
    textGeneration,
  } = useWorkflowCanvas();
  const composing = useRef(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const initialText = useRef("");
  const editing = id === editingTextNodeId;
  const text = data.text ?? "";
  const hasText = Boolean(text.trim());
  const generation = textGeneration?.states[id];
  const error =
    generation && "error" in generation ? generation.error : data.error;
  const size = useNodeAuthoritativeSize(
    id,
    width ?? textNodeSize.width,
    height ?? textNodeSize.height,
  );

  useLayoutEffect(() => {
    if (!editing || !editor.current) return;
    const field = editor.current;
    initialText.current = field.value;
    composing.current = false;
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
  }, [editing]);

  useLayoutEffect(
    () => () => setEditingTextNodeId?.(null, id),
    [id, setEditingTextNodeId],
  );

  function finishText(value: string) {
    if (value !== initialText.current) updateTextNodeContent?.(id, value);
    setEditingTextNodeId?.(null, id);
  }

  return (
    <WorkflowNodeFrame
      data-node-kind="text"
      data-free-resize="true"
      style={size}
      header={
        <WorkflowNodeLabel
          icon={<AlignLeft size={14} aria-hidden="true" />}
          label="文本"
        />
      }
    >
      <WorkflowNodeResizer
        selected={selected && !editing}
        keepAspectRatio={false}
        minWidth={240}
        minHeight={140}
      />
      <div
        className="workflow-generator-preview rounded-[inherit]! text-foreground"
        data-empty="true"
      >
        {editing ? (
          <textarea
            ref={editor}
            aria-label="编辑 Markdown 正文"
            className="nodrag nopan nowheel nokey block size-full resize-none bg-transparent px-4 py-3 font-mono text-sm leading-relaxed outline-none"
            defaultValue={text}
            maxLength={100_000}
            onDoubleClick={(event) => event.stopPropagation()}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            onBlur={(event) => finishText(event.currentTarget.value)}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (
                event.key !== "Escape" ||
                isComposing(event, composing.current)
              )
                return;
              event.preventDefault();
              event.currentTarget.blur();
            }}
          />
        ) : (
          <div
            className={
              hasText
                ? "nowheel size-full overflow-y-auto px-4 py-3"
                : "size-full"
            }
            data-text-node-content
            onDoubleClick={(event) => {
              event.stopPropagation();
              setEditingTextNodeId?.(id);
            }}
          >
            {hasText ? (
              <MarkdownRenderer text={text} variant="canvas" />
            ) : (
              <p className="flex size-full items-center justify-center p-4 text-center text-balance text-sm leading-relaxed text-muted-foreground">
                双击输入 Markdown 文本，或在下方使用 AI 生成
              </p>
            )}
          </div>
        )}
        {generation && "running" in generation && (
          <GenerationOverlay
            pending
            seed={id}
            loadingLabel="生成状态"
            loadingText="生成中"
            className="pointer-events-none absolute inset-0 rounded-[inherit]"
          />
        )}
        {!selected && error && (
          <p
            role="alert"
            className="pointer-events-none absolute inset-x-3 top-3 line-clamp-2 break-words rounded-md bg-card/95 p-2 text-xs text-destructive"
          >
            {error}
          </p>
        )}
      </div>
      <WorkflowPort
        type="target"
        id="input"
        title="输入图片或文本"
        connectable={isConnectable && !editing}
      />
      <WorkflowPort
        type="source"
        id="text"
        title="输出文本"
        connectable={isConnectable && !editing}
      />
    </WorkflowNodeFrame>
  );
}
