import { Button } from "@/components/ui/button";
import { sanitizeErrorMessage } from "@/lib/error-message";
import { localMediaUrl } from "@/lib/local-media-url";
import {
  ApiApplicationError,
  ApiAuthError,
  createImageRegionEditJob,
  fetchJob,
} from "@/lib/server-api";
import {
  type ImageToolRequest,
  imageToolModelBindingFor,
  isJobTerminal,
} from "@loomic/shared";
import {
  Eraser,
  Minus,
  Pencil,
  Plus,
  Redo2,
  Square,
  Undo2,
  X,
} from "lucide-react";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { type ImageAction, actionLabels } from "../utils/image-action";
import { useWorkflowCanvas } from "../workflow-context";
import { pngFile } from "./image-region-editor";

type Point = { x: number; y: number };
const tools = {
  brush: { label: "画笔", icon: Pencil },
  rect: { label: "矩形", icon: Square },
  eraser: { label: "橡皮", icon: Eraser },
};
type Tool = keyof typeof tools;
type Stroke = { tool: Tool; width: number; points: Point[] };
const bar =
  "nodrag nopan nowheel pointer-events-auto absolute flex items-center gap-2 rounded-xl border bg-card p-2 shadow-card";

export function ImageEraseEditor({
  assetId,
  nodeId,
  left,
  top,
  width,
  height,
  onSettings,
  onClose,
  source,
  operation = "erase",
}: {
  assetId: string;
  operation?: ImageAction;
  nodeId: string;
  left: number;
  top: number;
  width: number;
  height: number;
  onSettings: (trigger: HTMLElement) => void;
  onClose: () => void;
  source?:
    | {
        label: string;
        submit(selection: HTMLCanvasElement, note: string): Promise<void>;
      }
    | undefined;
}) {
  const {
    actions,
    imageModels,
    accessToken,
    canvas,
    uploadAsset,
    persistNow,
    syncRemote,
    refreshImageActions,
  } = useWorkflowCanvas();
  const label = actionLabels[operation];
  const saved = actions?.[operation];
  const model =
    saved?.type === "model"
      ? imageModels.find(
          (item) => item.id === `${saved.connectionId}:${saved.modelId}`,
        )
      : undefined;
  const binding = model && imageToolModelBindingFor(model, operation);
  const [tool, setTool] = useState<Tool>("brush");
  const [sizes, setSizes] = useState({ brush: 24, eraser: 24 });
  const [zoom, setZoom] = useState(1);
  const zoomPercent = Math.round(zoom * 100);
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [cursor, setCursor] = useState<Point | null>(null);
  const [count, setCount] = useState(0);
  const history = useRef<Stroke[]>([]);
  const stroke = useRef<Stroke>(null);
  const mask = useRef<HTMLCanvasElement>(null);
  const editor = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState("");
  const noteTooLong = note.trim().length > 2000;
  const noteRequired = !!source && operation === "repaint";
  const [phase, setPhase] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const request = useRef<ImageToolRequest>(null);
  const submittedJobId = useRef<string>(null);
  const lock = useRef(false);
  const controller = useRef<AbortController>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeButton.current?.focus();
    return () => controller.current?.abort();
  }, []);
  const fit = natural.width
    ? Math.min(width / natural.width, height / natural.height)
    : 0;
  const center = left + width / 2;
  const disabled = Boolean(phase || pending);
  const strokeTool = stroke.current?.tool ?? tool;
  const scale = fit * zoom;
  const diameter = stroke.current
    ? stroke.current.width * scale
    : tool === "rect"
      ? 0
      : sizes[tool];
  const imageWidth = natural.width * fit;
  const imageHeight = natural.height * fit;
  const showCursor =
    cursor &&
    !disabled &&
    fit > 0 &&
    diameter > 0 &&
    Math.abs(cursor.x - width / 2) < (imageWidth * zoom) / 2 &&
    Math.abs(cursor.y - height / 2) < (imageHeight * zoom) / 2;

  function repaint(items: Stroke[], draft = stroke.current) {
    const context = mask.current?.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, natural.width, natural.height);
    for (const item of draft ? [...items, draft] : items) {
      const first = item.points[0];
      const last = item.points[item.points.length - 1];
      if (!first || !last) continue;
      context.globalCompositeOperation =
        item.tool === "eraser" ? "destination-out" : "source-over";
      context.fillStyle = context.strokeStyle = "#ff00ff";
      if (item.tool === "rect") {
        context.fillRect(first.x, first.y, last.x - first.x, last.y - first.y);
      } else {
        context.lineWidth = item.width;
        context.lineCap = context.lineJoin = "round";
        context.beginPath();
        context.arc(first.x, first.y, item.width / 2, 0, Math.PI * 2);
        context.fill();
        context.beginPath();
        context.moveTo(first.x, first.y);
        for (const one of item.points.slice(1)) context.lineTo(one.x, one.y);
        context.stroke();
      }
    }
  }

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const box = editor.current?.getBoundingClientRect();
    if (box) {
      const x = event.clientX - box.left;
      const y = event.clientY - box.top;
      setCursor(
        x >= 0 && x < box.width && y >= 0 && y < box.height ? { x, y } : null,
      );
    }
    return {
      x: Math.max(
        0,
        Math.min(
          natural.width,
          ((event.clientX - bounds.left) / bounds.width) * natural.width,
        ),
      ),
      y: Math.max(
        0,
        Math.min(
          natural.height,
          ((event.clientY - bounds.top) / bounds.height) * natural.height,
        ),
      ),
    };
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    const next = point(event);
    if (!stroke.current) return;
    stroke.current.points.push(next);
    repaint(history.current.slice(0, count));
  }

  async function submit() {
    if (
      (operation !== "cutout" && !mask.current) ||
      lock.current ||
      noteTooLong ||
      (noteRequired && !note.trim()) ||
      (!source && !binding)
    )
      return;
    lock.current = true;
    const nextController = new AbortController();
    controller.current = nextController;
    const signal = nextController.signal;
    setError("");
    try {
      if (source && mask.current) {
        setPhase(`正在提交${label}…`);
        await source.submit(mask.current, note.trim());
        onClose();
        return;
      }
      if (!binding || !persistNow || !syncRemote) return;
      if (!request.current) {
        const input = {
          canvasId: canvas.id,
          sourceNodeId: nodeId,
          imageAssetId: assetId,
          binding,
          note: note.trim(),
          requestId: crypto.randomUUID(),
        };
        if (operation === "cutout") {
          setPhase("正在保存画布…");
          await persistNow();
          request.current = { ...input, operation };
        } else {
          if (!mask.current || !uploadAsset) return;
          setPhase("正在保存选区…");
          const file = await pngFile(
            mask.current,
            `${operation}-selection.png`,
          );
          await persistNow();
          request.current = {
            ...input,
            operation,
            selectionAssetId: await uploadAsset(file),
          };
        }
        setPending(true);
      }
      setPhase(`等待${label}任务…`);
      let { job } = submittedJobId.current
        ? await fetchJob(accessToken, submittedJobId.current, signal)
        : await createImageRegionEditJob(accessToken, request.current, signal);
      submittedJobId.current = job.id;
      while (!isJobTerminal(job)) {
        setPhase(
          job.status === "queued" ? `${label}任务排队中…` : `正在执行${label}…`,
        );
        await new Promise((resolve) => setTimeout(resolve, 1200));
        signal.throwIfAborted();
        ({ job } = await fetchJob(accessToken, job.id, signal));
      }
      if (job.status !== "succeeded") {
        request.current = null;
        submittedJobId.current = null;
        setPending(false);
        const message = job.error_message || `${label}任务失败，可以重试。`;
        throw new Error(
          job.generation_completed_at
            ? `供应商已出图，重新提交可能再次计费。${message}`
            : message,
        );
      }
      if (typeof job.result?.canvas_insert_error === "string") {
        setPending(false);
        throw new Error(
          `${job.result.canvas_insert_error} 重新提交可能再次计费。`,
        );
      }
      await syncRemote();
      onClose();
    } catch (failure) {
      if (
        !submittedJobId.current &&
        failure instanceof ApiApplicationError &&
        failure.status === 409
      ) {
        void refreshImageActions?.();
        void syncRemote?.();
      }
      if (
        !submittedJobId.current &&
        (failure instanceof ApiAuthError ||
          (failure instanceof ApiApplicationError &&
            [400, 403, 409].includes(failure.status ?? 0)))
      ) {
        request.current = null;
        setPending(false);
      }
      if (!signal.aborted)
        setError(
          sanitizeErrorMessage(failure, `${label}暂未完成，请重试或查询状态。`),
        );
    } finally {
      lock.current = false;
      if (!signal.aborted) setPhase("");
    }
  }

  if (operation === "cutout") {
    return (
      <div
        className={`${bar} -translate-x-1/2`}
        style={{ left: center, top }}
        role="toolbar"
        aria-label="抠图工具"
      >
        <Button
          variant="ghost"
          ref={closeButton}
          onClick={onClose}
          disabled={Boolean(phase)}
        >
          关闭
        </Button>
        {binding ? (
          <Button disabled={Boolean(phase)} onClick={() => void submit()}>
            {pending && !phase ? "查询抠图任务" : "开始抠图"}
          </Button>
        ) : (
          <Button
            variant="ghost"
            onClick={(event) => onSettings(event.currentTarget)}
          >
            未绑定兼容来源 · 去设置
          </Button>
        )}
        {phase && <output className="text-sm">{phase}</output>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    );
  }

  const NoteField = operation === "repaint" ? "textarea" : "input";
  return (
    <div
      className="pointer-events-none absolute inset-0"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape" && !disabled) onClose();
      }}
    >
      <div
        className={`${bar} -translate-x-1/2 whitespace-nowrap`}
        role="toolbar"
        aria-label={`${label}工具`}
        style={{ left: center, bottom: `calc(100% - ${top - 8}px)` }}
      >
        <Button
          size="icon-sm"
          variant="ghost"
          ref={closeButton}
          aria-label={`关闭${label}`}
          title={`关闭${label}`}
          disabled={disabled}
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
        <span className="h-5 w-px bg-border" aria-hidden="true" />
        {(Object.keys(tools) as Tool[]).map((kind) => {
          const { label, icon: Icon } = tools[kind];
          return (
            <Button
              key={kind}
              size="icon-sm"
              variant={tool === kind ? "secondary" : "ghost"}
              aria-label={label}
              title={label}
              aria-pressed={tool === kind}
              disabled={disabled}
              onClick={() => setTool(kind)}
            >
              <Icon aria-hidden="true" />
            </Button>
          );
        })}
        <span className="h-5 w-px bg-border" aria-hidden="true" />
        <label className="flex items-center gap-1 text-sm" title="粗细">
          <span>粗细</span>
          <input
            type="range"
            min={4}
            max={80}
            aria-label={`${tools[tool].label}粗细`}
            className="w-16 accent-primary"
            disabled={disabled || tool === "rect"}
            value={tool === "rect" ? sizes.brush : sizes[tool]}
            onChange={(event) =>
              setSizes({ ...sizes, [tool]: Number(event.currentTarget.value) })
            }
          />
        </label>
        <span className="h-5 w-px bg-border" aria-hidden="true" />
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="撤销"
          title="撤销"
          disabled={disabled || !count}
          onClick={() => {
            repaint(history.current.slice(0, count - 1));
            setCount(count - 1);
          }}
        >
          <Undo2 aria-hidden="true" />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="重做"
          title="重做"
          disabled={disabled || count >= history.current.length}
          onClick={() => {
            repaint(history.current.slice(0, count + 1));
            setCount(count + 1);
          }}
        >
          <Redo2 aria-hidden="true" />
        </Button>
        <span className="h-5 w-px bg-border" aria-hidden="true" />
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="缩小"
          title="缩小"
          disabled={disabled || zoom <= 0.5}
          onClick={() => setZoom(Math.max(0.5, zoom - 0.25))}
        >
          <Minus aria-hidden="true" />
        </Button>
        <output
          className="w-12 text-center text-xs tabular-nums"
          aria-label="当前缩放"
        >
          {zoomPercent}%
        </output>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="放大"
          title="放大"
          disabled={disabled || zoom >= 3}
          onClick={() => setZoom(Math.min(3, zoom + 0.25))}
        >
          <Plus aria-hidden="true" />
        </Button>
      </div>
      <div
        ref={editor}
        className="nodrag nopan nowheel pointer-events-auto absolute grid place-items-center overflow-hidden rounded-xl bg-muted"
        style={{ left, top, width, height }}
      >
        <div
          className="relative shrink-0"
          style={{
            width: imageWidth,
            height: imageHeight,
            transform: `scale(${zoom})`,
          }}
        >
          <img
            className="pointer-events-none h-full w-full"
            draggable={false}
            src={localMediaUrl("", assetId)}
            alt={`${label}原图`}
            onLoad={(event) => {
              const img = event.currentTarget;
              setNatural({
                width: img.naturalWidth,
                height: img.naturalHeight,
              });
            }}
            onError={() => setError("原图加载失败。")}
          />
          <canvas
            ref={mask}
            width={natural.width}
            height={natural.height}
            aria-label={`${label}选区`}
            className={`absolute inset-0 h-full w-full touch-none opacity-60 ${disabled ? "cursor-default" : strokeTool === "rect" ? "cursor-crosshair" : "cursor-none"}`}
            onPointerEnter={point}
            onPointerLeave={() => setCursor(null)}
            onPointerDown={(event) => {
              if (!fit || disabled || event.button !== 0 || stroke.current)
                return;
              event.currentTarget.setPointerCapture(event.pointerId);
              const next = point(event);
              stroke.current = {
                tool,
                width: tool === "rect" ? 0 : sizes[tool] / scale,
                points: [next],
              };
              repaint(history.current.slice(0, count));
            }}
            onPointerMove={move}
            onPointerUp={(event) => {
              if (!stroke.current) return;
              move(event);
              history.current = [
                ...history.current.slice(0, count),
                stroke.current,
              ];
              stroke.current = null;
              setCount(count + 1);
            }}
            onPointerCancel={() => {
              setCursor(null);
              stroke.current = null;
              repaint(history.current.slice(0, count));
            }}
          />
        </div>
        {showCursor && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary shadow-[0_0_0_1px_var(--background)]"
            style={{
              left: cursor.x,
              top: cursor.y,
              width: diameter,
              height: diameter,
            }}
          />
        )}
      </div>
      <div
        className={`${bar} w-max max-w-[95%] -translate-x-1/2 flex-wrap`}
        aria-label={`${label}执行栏`}
        style={{ left: center, top: top + height + 8 }}
      >
        {source || binding ? (
          <span className="text-sm">
            {source?.label ?? model?.displayName ?? binding?.modelId}
          </span>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            onClick={(event) => onSettings(event.currentTarget)}
          >
            未绑定来源 · 去设置
          </Button>
        )}
        {(!source || noteRequired) && (
          <NoteField
            rows={operation === "repaint" ? 2 : undefined}
            className="min-w-0 rounded-md border bg-background px-2 py-1 text-sm"
            placeholder={
              operation === "repaint"
                ? noteRequired
                  ? "描述你想改变什么"
                  : "描述你想改变什么（选填）"
                : "补充说明（可选）"
            }
            aria-label={
              operation === "repaint"
                ? noteRequired
                  ? "描述你想改变什么"
                  : "描述你想改变什么（选填）"
                : "补充说明"
            }
            required={noteRequired}
            aria-invalid={noteTooLong || undefined}
            disabled={disabled}
            value={note}
            onChange={(event) => setNote(event.currentTarget.value)}
          />
        )}
        <Button
          size="sm"
          disabled={
            (!source && !binding) ||
            !count ||
            Boolean(phase) ||
            noteTooLong ||
            (noteRequired && !note.trim())
          }
          onClick={() => void submit()}
        >
          {pending && !phase
            ? `查询${label}任务`
            : operation === "repaint"
              ? label
              : "移除"}
        </Button>
        {phase && <output className="text-sm">{phase}</output>}
        {noteTooLong && <span role="alert">描述最多 2000 字符。</span>}
        {error && (
          <p role="alert" className="basis-full text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
