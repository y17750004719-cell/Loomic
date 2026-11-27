import { useComposerBoundary } from "@/components/canvas/composer-boundary";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { assetDownloadUrl } from "@/lib/local-media-url";
import { Download, MoreHorizontal, Settings2 } from "lucide-react";
import { useRef } from "react";
import type { WorkflowOutput } from "../types";
import type { ImageAction } from "../utils/image-action";
import {
  type SelectionTool,
  type SelectionToolPreference,
  allSelectionTools,
  selectionTools,
} from "../utils/selection-tools";

const selectionToolbarHeight = 42;
const control =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-muted-foreground";

export function SelectionToolbar({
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
  blocked = false,
  busy = false,
  disabledActions,
}: {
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
  blocked?: boolean;
  busy?: boolean;
  disabledActions?: ReadonlySet<ImageAction>;
}) {
  const moreRef = useRef<HTMLButtonElement>(null);
  const moreTools = allSelectionTools.filter(
    (id) => !preference.pinned.includes(id),
  );
  const download = assetDownloadUrl(assetId);
  const collisionBoundary = useComposerBoundary();
  const isToolDisabled = (id: SelectionTool) =>
    blocked ||
    (id === "crop"
      ? busy
      : id !== "download" && (busy || disabledActions?.has(id) === true));
  const stopDownload = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (blocked) event.preventDefault();
  };
  const run = (
    id: Exclude<SelectionTool, "download">,
    trigger: HTMLElement,
  ) => {
    if (id === "crop") onCrop?.();
    else onAction(id, trigger);
  };
  return (
    <div
      role="toolbar"
      aria-label={video ? "视频工具" : "图片工具"}
      className="nodrag nopan nowheel pointer-events-auto absolute z-[101] flex w-max max-w-[calc(100vw-24px)] items-center gap-1 rounded-xl border border-border bg-card/95 px-1 shadow-card backdrop-blur-lg motion-safe:transition-opacity"
      style={{
        left: x,
        height: selectionToolbarHeight,
        top: top - selectionToolbarHeight - 8,
        transform: "translateX(-50%)",
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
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
                  disabled={blocked}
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
            aria-disabled={blocked}
            tabIndex={blocked ? -1 : undefined}
            onClick={stopDownload}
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
                  <Icon key={id} size={16} aria-hidden="true" />
                  {preference.showNames && label}
                </>
              );
              return id === "download" ? (
                <a
                  key={id}
                  className={className}
                  aria-disabled={blocked}
                  tabIndex={blocked ? -1 : undefined}
                  onClick={stopDownload}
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
                  disabled={isToolDisabled(id)}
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
                disabled={blocked}
                aria-label="更多工具"
                title="更多工具"
              >
                <MoreHorizontal size={16} aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                collisionBoundary={collisionBoundary}
                positionerClassName="z-[110]"
                className="motion-reduce:animate-none"
                onPointerDown={(event) => event.stopPropagation()}
              >
                {moreTools.map((id) => {
                  const { label, icon: Icon } = selectionTools[id];
                  const content = (
                    <>
                      <Icon key={id} aria-hidden="true" />
                      {label}
                    </>
                  );
                  return id === "download" ? (
                    <DropdownMenuItem
                      key={id}
                      disabled={isToolDisabled(id)}
                      render={
                        <a
                          href={download}
                          download="image.png"
                          aria-label="下载图片"
                          aria-disabled={blocked}
                          tabIndex={blocked ? -1 : undefined}
                          onClick={stopDownload}
                        >
                          <span className="sr-only">下载图片</span>
                        </a>
                      }
                    >
                      {content}
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem
                      key={id}
                      disabled={isToolDisabled(id)}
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
            disabled={blocked || busy}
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
