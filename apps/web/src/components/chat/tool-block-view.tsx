"use client";

import { motion } from "framer-motion";
import {
  ChevronRight,
  Eye,
  Image as ImageIcon,
  Palette,
  Search,
  Video,
  Wrench,
} from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { ImageArtifact, ToolBlock } from "@loomic/shared";
import { ChatImage } from "./image-lightbox";
import {
  ImageArtifactCard,
  MediaErrorCard,
  MediaShimmer,
} from "./tool-media-preview";
import { ToolOutputRenderer } from "./tool-output-renderer";
import {
  formatModelDisplayName,
  formatOutputPreview,
  formatParamName,
  formatParamValue,
  getToolConfig,
  isHumanReadable,
} from "./utils";

function ToolIcon({
  type,
  className = "h-3.5 w-3.5",
}: { type: string; className?: string }) {
  const icons: Record<string, React.ComponentType<{ className?: string }>> = {
    eye: Eye,
    image: ImageIcon,
    video: Video,
    palette: Palette,
    search: Search,
    brush: Wrench,
  };
  const Icon = icons[type] ?? Wrench;
  return <Icon aria-hidden="true" className={className} />;
}

function findSidebarRect(el: HTMLElement | null): DOMRect | null {
  let node = el;
  while (node) {
    if (node.style.width && node.classList.contains("shrink-0"))
      return node.getBoundingClientRect();
    node = node.parentElement;
  }
  return null;
}

export const ToolBlockView = React.memo(function ToolBlockView({
  block,
  accessToken,
}: { block: ToolBlock; accessToken?: string }) {
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelRight, setPanelRight] = useState(416);
  const containerRef = useRef<HTMLDivElement>(null);
  const config = getToolConfig(block.toolName);
  const completed = block.status === "completed";
  const input = block.input;
  const output = block.output;
  const hasInput = Boolean(input && Object.keys(input).length);
  const hasOutput = Boolean(output && Object.keys(output).length);
  const hasDetails = hasInput || hasOutput;
  const isImageTool = block.toolName === "generate_image";
  const isVideoTool = block.toolName === "generate_video";
  const isMediaTool = isImageTool || isVideoTool;
  const modelName = typeof input?.model === "string" ? input.model : undefined;
  const aspectRatio =
    (typeof input?.aspectRatio === "string"
      ? input.aspectRatio
      : typeof input?.aspect_ratio === "string"
        ? input.aspect_ratio
        : undefined) ?? (isVideoTool ? "16:9" : "1:1");
  const legacyImageUrl =
    typeof output?.imageUrl === "string" && output.imageUrl
      ? output.imageUrl
      : undefined;
  const legacyImageArtifact: ImageArtifact | undefined = legacyImageUrl
    ? {
        type: "image",
        url: legacyImageUrl,
        assetId:
          typeof output?.assetId === "string" ? output.assetId : undefined,
        title: typeof output?.title === "string" ? output.title : undefined,
        mimeType:
          typeof output?.mimeType === "string" ? output.mimeType : "image/png",
        width: typeof output?.width === "number" ? output.width : 1024,
        height: typeof output?.height === "number" ? output.height : 1024,
      }
    : undefined;
  const imageArtifact =
    block.artifacts?.find(
      (artifact): artifact is ImageArtifact => artifact.type === "image",
    ) ?? (isImageTool ? legacyImageArtifact : undefined);
  const mediaError =
    isMediaTool &&
    completed &&
    !imageArtifact &&
    typeof output?.error === "string"
      ? output.error
      : undefined;
  const title =
    block.outputSummary && isHumanReadable(block.outputSummary)
      ? block.outputSummary
      : config.label;
  const previewLines = output ? formatOutputPreview(output) : [];
  const showCard = Boolean(
    config.showCard && completed && (block.outputSummary || hasOutput),
  );

  const openPanel = useCallback(() => {
    const rect = findSidebarRect(containerRef.current);
    if (rect) setPanelRight(window.innerWidth - rect.left + 12);
    setPanelOpen(true);
  }, []);

  return (
    <div ref={containerRef} className="space-y-1.5">
      <div className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
        {block.status === "running" ? (
          <div className="h-3.5 w-3.5 animate-spin rounded-full border-[1.5px] border-muted-foreground/30 border-t-muted-foreground" />
        ) : (
          <span className="text-muted-foreground">✓</span>
        )}
        <span className="truncate font-medium">
          {isMediaTool && modelName
            ? formatModelDisplayName(modelName)
            : config.label}
        </span>
      </div>
      {isMediaTool && !completed && (
        <MediaShimmer
          isVideoTool={isVideoTool}
          aspectRatio={aspectRatio}
          {...(modelName ? { modelName } : {})}
        />
      )}
      {mediaError && (
        <MediaErrorCard isVideoTool={isVideoTool} error={mediaError} />
      )}
      {isImageTool && completed && imageArtifact ? (
        <ImageArtifactCard
          artifact={imageArtifact}
          cardTitle={title}
          {...(modelName ? { modelName } : {})}
          aspectRatio={aspectRatio}
          hasDetails={hasDetails}
          onOpenPanel={openPanel}
          {...(accessToken ? { accessToken } : {})}
        />
      ) : showCard ? (
        <div className="rounded-xl border border-border p-3">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 shrink-0 rounded-lg bg-muted p-1.5 text-muted-foreground">
              <ToolIcon type={config.icon} className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="line-clamp-1 text-sm font-semibold text-foreground">
                {title}
              </div>
              {previewLines.length > 0 && (
                <div className="mt-0.5 space-y-px">
                  {previewLines.map((line) => (
                    <div
                      key={line}
                      className="truncate text-[11px] text-muted-foreground"
                    >
                      {line}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          {hasDetails && (
            <button
              type="button"
              onClick={openPanel}
              className="mt-2 flex items-center gap-0.5 text-[12px] text-muted-foreground hover:text-foreground"
            >
              <ChevronRight className="h-3 w-3" />
              查看详情
            </button>
          )}
        </div>
      ) : null}
      {panelOpen &&
        hasDetails &&
        createPortal(
          <ToolDetailPanel
            block={block}
            rightOffset={panelRight}
            onClose={() => setPanelOpen(false)}
            {...(accessToken ? { accessToken } : {})}
          />,
          document.body,
        )}
    </div>
  );
});

function ToolDetailPanel({
  block,
  rightOffset,
  onClose,
  accessToken,
}: {
  block: ToolBlock;
  rightOffset: number;
  onClose: () => void;
  accessToken?: string;
}) {
  const [inputExpanded, setInputExpanded] = useState(false);
  const config = getToolConfig(block.toolName);
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="fixed inset-0 z-[1000]"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, x: 24 }}
        animate={{ opacity: 1, x: 0 }}
        className="fixed top-1/2 flex max-h-[640px] min-h-[240px] w-[520px] max-w-[calc(100vw-24px)] -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-card shadow-lg"
        style={{ right: rightOffset }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <ToolIcon
              type={config.icon}
              className="h-4 w-4 text-muted-foreground"
            />
            <h3 className="text-sm font-semibold text-foreground">
              {config.label}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Close details"
          >
            ×
          </button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-4 pb-4">
          {block.input && Object.keys(block.input).length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setInputExpanded((value) => !value)}
                className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                aria-expanded={inputExpanded}
              >
                <ChevronRight
                  className={`h-3 w-3 transition-transform ${inputExpanded ? "rotate-90" : ""}`}
                />
                输入参数
              </button>
              {inputExpanded && (
                <div className="mt-2 space-y-1.5">
                  {Object.entries(block.input).map(([key, value]) => (
                    <div key={key} className="rounded-lg bg-muted px-3 py-2">
                      <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                        {formatParamName(key)}
                      </div>
                      <div className="mt-0.5 whitespace-pre-wrap break-all text-xs text-foreground">
                        {formatParamValue(value)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {block.output ? (
            <ToolOutputRenderer
              toolName={block.toolName}
              output={block.output}
            />
          ) : block.outputSummary ? (
            <div>
              <div className="mb-2 text-xs font-medium text-muted-foreground">
                输出
              </div>
              <div className="rounded-lg bg-muted px-3 py-2.5 text-sm leading-relaxed text-foreground">
                {block.outputSummary}
              </div>
            </div>
          ) : null}
          {block.artifacts?.length ? (
            <div>
              <div className="mb-2 text-xs font-medium text-muted-foreground">
                附件
              </div>
              <div className="flex flex-wrap gap-2">
                {block.artifacts.map((artifact) =>
                  artifact.type === "image" ? (
                    <ChatImage
                      key={artifact.url}
                      src={artifact.url}
                      alt={artifact.title ?? "Generated image"}
                      className="max-w-[200px] rounded-lg border border-border"
                      {...(artifact.assetId
                        ? { assetId: artifact.assetId }
                        : {})}
                      {...(accessToken ? { accessToken } : {})}
                    />
                  ) : null,
                )}
              </div>
            </div>
          ) : null}
        </div>
      </motion.div>
    </motion.div>
  );
}
