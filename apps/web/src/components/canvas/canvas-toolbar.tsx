"use client";

import {
  ArrowUpRight,
  Circle,
  Hand,
  ImageUp,
  Minus,
  MousePointer2,
  Pencil,
  Sparkles,
  Square,
  Type,
  Video,
} from "lucide-react";

export type CanvasTool =
  | "hand"
  | "selection"
  | "rectangle"
  | "ellipse"
  | "arrow"
  | "line"
  | "freedraw"
  | "text"
  | "image";
type ToolGroup =
  | { kind: "tool"; type: CanvasTool }
  | { kind: "separator"; id: string };
const TOOL_GROUPS: ToolGroup[] = [
  { kind: "tool", type: "hand" },
  { kind: "tool", type: "selection" },
  { kind: "separator", id: "separator-1" },
  { kind: "tool", type: "rectangle" },
  { kind: "tool", type: "ellipse" },
  { kind: "tool", type: "arrow" },
  { kind: "tool", type: "line" },
  { kind: "tool", type: "freedraw" },
  { kind: "separator", id: "separator-2" },
  { kind: "tool", type: "text" },
  { kind: "tool", type: "image" },
];
const TOOL_ICONS: Record<
  CanvasTool,
  React.ComponentType<{ className?: string }>
> = {
  hand: Hand,
  selection: MousePointer2,
  rectangle: Square,
  ellipse: Circle,
  arrow: ArrowUpRight,
  line: Minus,
  freedraw: Pencil,
  text: Type,
  image: ImageUp,
};
const TOOL_LABELS: Record<CanvasTool, string> = {
  hand: "拖拽画布 (H)",
  selection: "选择 (V)",
  rectangle: "矩形 (R)",
  ellipse: "椭圆 (O)",
  arrow: "箭头 (A)",
  line: "直线 (L)",
  freedraw: "画笔 (P)",
  text: "文字 (T)",
  image: "图片 (9)",
};

export function CanvasToolbar({
  activeTool,
  onToolChange,
  onCreateImage,
  onCreateVideo,
  imageActive = false,
  videoActive = false,
  leftPanelOpen = false,
  chatOpen = false,
  sidebarWidth = 400,
  workflow = false,
}: {
  activeTool: string;
  onToolChange: (tool: CanvasTool) => void;
  onCreateImage: () => void;
  onCreateVideo: () => void;
  imageActive?: boolean;
  videoActive?: boolean;
  leftPanelOpen?: boolean;
  chatOpen?: boolean;
  sidebarWidth?: number;
  workflow?: boolean;
}) {
  return (
    <div
      className="absolute bottom-5 z-30 flex items-center gap-0.5 rounded-xl border border-border bg-card/75 p-1 shadow-card backdrop-blur-lg transition-[left,transform] duration-200"
      style={{
        left: leftPanelOpen ? "calc(140px + 50%)" : "50%",
        transform: chatOpen
          ? `translateX(calc(-50% - ${sidebarWidth / 2}px))`
          : "translateX(-50%)",
      }}
    >
      {(workflow
        ? TOOL_GROUPS.filter((item) =>
            item.kind === "separator"
              ? item.id === "separator-1"
              : ["hand", "selection", "image"].includes(item.type),
          )
        : TOOL_GROUPS
      ).map((tool) => {
        if (tool.kind === "separator")
          return <div key={tool.id} className="mx-0.5 h-6 w-px bg-border" />;
        const Icon = TOOL_ICONS[tool.type];
        const active = activeTool === tool.type;
        return (
          <button
            key={tool.type}
            type="button"
            title={TOOL_LABELS[tool.type]}
            aria-label={
              workflow && tool.type === "image"
                ? "图片素材"
                : TOOL_LABELS[tool.type]
            }
            onMouseDown={(event) => {
              event.preventDefault();
              if (!workflow) onToolChange(tool.type);
            }}
            onClick={() => {
              if (workflow) onToolChange(tool.type);
            }}
            className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${active ? "bg-foreground/[0.08] text-foreground" : "text-foreground/60 hover:bg-foreground/[0.04] hover:text-foreground"}`}
          >
            <Icon className="size-4" />
          </button>
        );
      })}
      <div className="mx-0.5 h-6 w-px bg-border" />
      <button
        type="button"
        title="AI 生成图片"
        aria-label={workflow ? "图片生成" : "AI 生成图片"}
        onClick={onCreateImage}
        className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${imageActive ? "bg-foreground/[0.08] text-foreground" : "text-foreground/60 hover:bg-foreground/[0.04] hover:text-foreground"}`}
      >
        <Sparkles className="size-4" />
      </button>
      <button
        type="button"
        title="AI 生成视频"
        aria-label={workflow ? "视频生成" : "AI 生成视频"}
        onClick={onCreateVideo}
        className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${videoActive ? "bg-foreground/[0.08] text-foreground" : "text-foreground/60 hover:bg-foreground/[0.04] hover:text-foreground"}`}
      >
        <Video className="size-4" />
      </button>
    </div>
  );
}
