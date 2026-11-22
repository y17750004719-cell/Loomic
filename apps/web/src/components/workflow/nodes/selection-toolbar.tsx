import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { assetDownloadUrl } from "@/lib/local-media-url";
import { Download, MoreHorizontal, Settings2 } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { WorkflowOutput } from "../types";
import {
  type SelectionTool,
  type SelectionToolPreference,
  allSelectionTools,
  selectionTools,
} from "../utils/selection-tools";
import type { ImageAction } from "../utils/image-action";

const selectionToolbarHeight = 42;
const control =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function SelectionToolbar({
  boundary,
  x,
  top,
  assetId,
  video,
  preference,
  outputs,
  currentOutputId,
  onSelectOutput,
  onCrop,
  onAction,
  onSettings,
}: {
  boundary: HTMLElement;
  x: number;
  top: number;
  assetId: string;
  video: boolean;
  preference: SelectionToolPreference;
  outputs?: WorkflowOutput[] | undefined;
  currentOutputId?: string | undefined;
  onSelectOutput: (id: string) => void;
  onCrop?: () => void;
  onAction: (action: ImageAction, trigger: HTMLElement) => void;
  onSettings: (trigger: HTMLElement) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const moreTools = allSelectionTools.filter(
    (id) => !preference.pinned.includes(id),
  );
  const download = assetDownloadUrl(assetId);
  const run = (
    id: Exclude<SelectionTool, "download">,
    trigger: HTMLElement,
  ) => {
    if (id === "crop") onCrop?.();
    else onAction(id, trigger);
  };
  const [left, setLeft] = useState<number>();
  useLayoutEffect(() => {
    const toolbar = ref.current;
    if (!toolbar) return;
    const update = () => {
      const width = toolbar.offsetWidth;
      setLeft(
        Math.max(8, Math.min(x - width / 2, boundary.clientWidth - width - 8)),
      );
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(boundary);
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, [boundary, x]);
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={video ? "视频工具" : "图片工具"}
      className="nodrag nowheel pointer-events-auto absolute z-[101] flex items-center gap-1 rounded-xl border border-border bg-card/95 px-1 shadow-card backdrop-blur-lg motion-safe:transition-opacity"
      style={{
        left: left ?? x,
        height: selectionToolbarHeight,
        top: top - selectionToolbarHeight - 8,
        maxWidth: "calc(100% - 16px)",
      }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {video ? (
        <>
          {outputs && outputs.length > 1 && (
            <div className="flex min-w-0 gap-1 overflow-x-auto">
              {outputs.map((output, index) => (
                <button
                  key={output.id}
                  type="button"
                  className={control}
                  aria-label={`选择第 ${index + 1} 个生成结果`}
                  aria-pressed={output.id === currentOutputId}
                  onClick={() => onSelectOutput(output.id)}
                >
                  {index + 1}
                </button>
              ))}
            </div>
          )}
          <a
            className={control}
            aria-label="下载视频"
            title="下载视频"
            href={download}
            download="video.mp4"
          >
            <Download size={16} aria-hidden="true" />
          </a>
        </>
      ) : (
        <>
          <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
            {preference.pinned.map((id) => {
              const { label, icon: Icon } = selectionTools[id];
              const className = `${control} ${preference.showNames ? "w-auto gap-1.5 px-2 text-xs whitespace-nowrap" : ""}`;
              const content = (
                <>
                  <Icon size={16} aria-hidden="true" />
                  {preference.showNames && label}
                </>
              );
              return id === "download" ? (
                <a
                  key={id}
                  className={className}
                  aria-label={label}
                  title={label}
                  href={download}
                  download="image.png"
                >
                  {content}
                </a>
              ) : (
                <button
                  key={id}
                  type="button"
                  className={className}
                  aria-label={label}
                  title={label}
                  onClick={(event) => run(id, event.currentTarget)}
                >
                  {content}
                </button>
              );
            })}
          </div>
          {moreTools.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                ref={moreRef}
                className={control}
                aria-label="更多工具"
                title="更多工具"
              >
                <MoreHorizontal size={16} aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                positionerClassName="z-[102]"
                className="motion-reduce:animate-none"
                onPointerDown={(event) => event.stopPropagation()}
              >
                {moreTools.map((id) => {
                  const { label, icon: Icon } = selectionTools[id];
                  const content = (
                    <>
                      <Icon aria-hidden="true" />
                      {label}
                    </>
                  );
                  return id === "download" ? (
                    <DropdownMenuItem
                      key={id}
                      render={<a href={download} download="image.png" />}
                    >
                      {content}
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem
                      key={id}
                      onClick={(event) =>
                        run(id, moreRef.current ?? event.currentTarget)
                      }
                    >
                      {content}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <button
            type="button"
            className={control}
            aria-label="图片工具设置"
            title="图片工具设置"
            onClick={(event) => onSettings(event.currentTarget)}
          >
            <Settings2 size={16} aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}
