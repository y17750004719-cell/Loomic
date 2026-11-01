"use client";

import {
  Check,
  ChevronRight,
  CircleHelp,
  Eye,
  Image as ImageIcon,
  LoaderCircle,
  Palette,
  Search,
  Video,
  Wrench,
  X,
} from "lucide-react";
import React, { useId, useState } from "react";

import {
  type ImageArtifact,
  type ToolBlock,
  isToolReadonly,
} from "@loomic/shared";
import { ChatImage } from "./image-lightbox";
import {
  ImageArtifactCard,
  MediaErrorCard,
  MediaShimmer,
} from "./tool-media-preview";
import { ToolOutputRenderer } from "./tool-output-renderer";
import {
  formatParamName,
  getToolConfig,
  getToolSummary,
  isHumanReadable,
  isToolFailure,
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

export const ToolBlockView = React.memo(function ToolBlockView({
  block,
  accessToken,
}: { block: ToolBlock; accessToken?: string }) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const readonly = React.useMemo(
    () => isToolReadonly(block.toolName),
    [block.toolName],
  );
  const config = getToolConfig(block.toolName);
  const completed =
    block.status === "completed" && block.output?.jobPending !== true;
  const failed = completed && isToolFailure(block);
  const unconfirmed = block.output?.jobStatus === "unconfirmed";
  const statusLabel = unconfirmed
    ? "结果待确认"
    : !completed
      ? "运行中"
      : failed
        ? "失败"
        : "已完成";
  const summary = getToolSummary(block.toolName, block.input);
  const input = block.input;
  const output = block.output;
  const hasInput = Boolean(input && Object.keys(input).length);
  const hasOutput = Boolean(output && Object.keys(output).length);
  const hasDetails = Boolean(
    hasInput || hasOutput || block.outputSummary || block.artifacts?.length,
  );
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
  return (
    <div className="min-w-0 max-w-full space-y-1">
      {isMediaTool && !completed && (
        <MediaShimmer
          isVideoTool={isVideoTool}
          aspectRatio={aspectRatio}
          {...(modelName ? { modelName } : {})}
          {...(block.output?.jobStatus && block.outputSummary
            ? { statusText: block.outputSummary }
            : {})}
        />
      )}
      {isMediaTool && output?.jobStatus === "unconfirmed" && (
        <output className="block px-2 text-xs text-muted-foreground">
          {block.outputSummary}
        </output>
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
          onOpenPanel={() => setExpanded(true)}
          {...(accessToken ? { accessToken } : {})}
        />
      ) : null}
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        disabled={!hasDetails}
        aria-label={`${summary}，${statusLabel}`}
        aria-expanded={hasDetails ? expanded : undefined}
        aria-controls={hasDetails ? detailsId : undefined}
        title={summary}
        className="flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground transition-colors enabled:hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {!completed ? (
          <LoaderCircle
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 motion-safe:animate-spin"
          />
        ) : unconfirmed ? (
          <CircleHelp aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        ) : failed ? (
          <X
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-destructive"
          />
        ) : (
          <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        )}
        <ToolIcon type={config.icon} className="h-3.5 w-3.5 shrink-0" />
        {readonly && (
          <span className="shrink-0 rounded bg-green-100 px-1.5 py-0.5 text-[10px] text-green-800 dark:bg-green-950 dark:text-green-300">
            只读
          </span>
        )}
        <span className="min-w-0 flex-1 truncate">{summary}</span>
        {hasDetails && (
          <ChevronRight
            aria-hidden="true"
            className={`h-3.5 w-3.5 shrink-0 transition-transform motion-reduce:transition-none ${expanded ? "rotate-90" : ""}`}
          />
        )}
      </button>
      {expanded && hasDetails && (
        <section
          id={detailsId}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Scrollable details need keyboard access.
          tabIndex={0}
          aria-label={`${config.label}详情`}
          className="ml-5 max-h-80 min-w-0 space-y-3 overflow-auto border-l border-border py-2 pl-3 text-xs text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [overflow-wrap:anywhere]"
        >
          {hasInput && input && (
            <div>
              <div className="mb-2 font-medium">输入参数</div>
              <dl className="space-y-2">
                {Object.entries(input).map(([key, value]) => (
                  <div key={key}>
                    <dt className="text-[11px]">{formatParamName(key)}</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap">
                      {typeof value === "string"
                        ? value
                        : JSON.stringify(value, null, 2)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
          {hasOutput && output ? (
            <ToolOutputRenderer toolName={block.toolName} output={output} />
          ) : block.outputSummary ? (
            <pre className="whitespace-pre-wrap rounded-md bg-muted/50 p-3 font-mono text-xs leading-5">
              {block.outputSummary}
            </pre>
          ) : null}
          {block.artifacts?.map((artifact) =>
            artifact.type === "image" ? (
              <ChatImage
                key={artifact.url}
                src={artifact.url}
                alt={artifact.title ?? "Generated image"}
                className="max-w-full rounded-lg border border-border"
                {...(artifact.assetId ? { assetId: artifact.assetId } : {})}
                {...(accessToken ? { accessToken } : {})}
              />
            ) : null,
          )}
        </section>
      )}
    </div>
  );
});
