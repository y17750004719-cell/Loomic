import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { sanitizeErrorMessage } from "@/lib/error-message";
import { localMediaUrl } from "@/lib/local-media-url";
import { type PointerEvent, useRef, useState } from "react";

import { paintMask } from "../utils/brush-mask";

type Point = { x: number; y: number };
type Crop = Point & { width: number; height: number };

export function pngFile(canvas: HTMLCanvasElement, name: string) {
  return new Promise<File>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(new File([blob], name, { type: "image/png" }));
      else reject(new Error("无法导出 PNG。"));
    }, "image/png");
  });
}

export function ImageRegionEditor({
  assetId,
  maskFormat,
  onClose,
  onSave,
}: {
  assetId: string;
  maskFormat?: "transparent-brush" | "white-brush";
  onClose: () => void;
  onSave: (file: File, width: number, height: number) => Promise<void>;
}) {
  const image = useRef<HTMLImageElement>(null);
  const brush = useRef<HTMLCanvasElement>(null);
  const [painted, setPainted] = useState(false);
  const [brushSize, setBrushSize] = useState(20);
  const start = useRef<Point>(null);
  const [crop, setCrop] = useState<Crop>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  function point(event: PointerEvent<HTMLDivElement>): Point {
    const box = event.currentTarget.getBoundingClientRect();
    const img = image.current!;
    return {
      x: Math.round(
        Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) *
          img.naturalWidth,
      ),
      y: Math.round(
        Math.max(0, Math.min(1, (event.clientY - box.top) / box.height)) *
          img.naturalHeight,
      ),
    };
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const origin = start.current;
    if (!origin) return;
    const end = point(event);
    if (maskFormat) {
      const ctx = brush.current?.getContext("2d");
      if (!ctx) return;
      const scale =
        image.current!.naturalWidth / event.currentTarget.clientWidth;
      ctx.lineCap = "round";
      ctx.strokeStyle = "white";
      ctx.fillStyle = "white";
      ctx.lineWidth = brushSize * scale;
      ctx.beginPath();
      ctx.arc(end.x, end.y, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      if (origin.x !== end.x || origin.y !== end.y) {
        ctx.beginPath();
        ctx.moveTo(origin.x, origin.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();
      }
      start.current = end;
      setPainted(true);
      return;
    }
    setCrop({
      x: Math.min(origin.x, end.x),
      y: Math.min(origin.y, end.y),
      width: Math.abs(end.x - origin.x),
      height: Math.abs(end.y - origin.y),
    });
  }
  const img = image.current;
  const valid = Boolean(
    img &&
      crop &&
      crop.x >= 0 &&
      crop.y >= 0 &&
      crop.width > 0 &&
      crop.height > 0 &&
      crop.x + crop.width <= img.naturalWidth &&
      crop.y + crop.height <= img.naturalHeight,
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        className="sm:max-w-3xl motion-reduce:animate-none"
        showCloseButton={false}
      >
        <DialogTitle>{maskFormat ? "擦除区域" : "裁剪图片"}</DialogTitle>
        <DialogDescription>
          {maskFormat
            ? "涂抹要擦除的区域。"
            : "拖出裁剪框，或输入原图像素坐标。"}
        </DialogDescription>
        <div className="flex justify-center overflow-hidden rounded-md bg-muted">
          <div
            className="relative w-fit touch-none select-none cursor-crosshair"
            onPointerDown={(event) => {
              if (!ready || busy || start.current || event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              start.current = point(event);
              move(event);
            }}
            onPointerMove={move}
            onPointerUp={(event) => {
              move(event);
              start.current = null;
            }}
            onPointerCancel={() => {
              start.current = null;
            }}
          >
            <img
              ref={image}
              src={localMediaUrl("", assetId)}
              crossOrigin="anonymous"
              alt={maskFormat ? "擦除预览" : "裁剪预览"}
              draggable={false}
              className="pointer-events-none block max-h-[55vh] max-w-full"
              onError={() => setError("原图加载失败。")}
              onLoad={(event) => {
                setReady(true);
                setCrop({
                  x: 0,
                  y: 0,
                  width: event.currentTarget.naturalWidth,
                  height: event.currentTarget.naturalHeight,
                });
              }}
            />
            {maskFormat && crop && (
              <canvas
                ref={brush}
                width={crop.width}
                height={crop.height}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 size-full opacity-60"
                style={{
                  filter:
                    "brightness(0) saturate(100%) invert(38%) sepia(68%) saturate(549%) hue-rotate(156deg)",
                }}
              />
            )}
            {!maskFormat && crop && img && ready && (
              <div
                className="pointer-events-none absolute outline-2 outline-white shadow-[0_0_0_9999px_#0007]"
                style={{
                  left: `${(crop.x / img.naturalWidth) * 100}%`,
                  top: `${(crop.y / img.naturalHeight) * 100}%`,
                  width: `${(crop.width / img.naturalWidth) * 100}%`,
                  height: `${(crop.height / img.naturalHeight) * 100}%`,
                }}
              />
            )}
          </div>
        </div>
        {maskFormat && (
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2">
              笔刷大小
              <input
                type="range"
                min={4}
                max={80}
                value={brushSize}
                disabled={busy}
                onChange={(event) =>
                  setBrushSize(event.currentTarget.valueAsNumber)
                }
              />
            </label>
            <Button
              variant="ghost"
              disabled={busy || !painted}
              onClick={() => {
                const canvas = brush.current;
                canvas
                  ?.getContext("2d")
                  ?.clearRect(0, 0, canvas.width, canvas.height);
                setPainted(false);
              }}
            >
              清除笔刷
            </Button>
          </div>
        )}
        {!maskFormat && crop && (
          <div className="grid grid-cols-4 gap-2">
            {(
              [
                ["x", "左"],
                ["y", "上"],
                ["width", "宽"],
                ["height", "高"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="grid gap-1 text-xs">
                {label}
                <input
                  type="number"
                  min={0}
                  value={crop[key]}
                  disabled={busy}
                  className="min-w-0 rounded-md border border-border bg-background px-2 py-1"
                  onChange={(event) =>
                    setCrop({
                      ...crop,
                      [key]: Math.trunc(Number(event.currentTarget.value)),
                    })
                  }
                />
              </label>
            ))}
          </div>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={onClose}>
            取消
          </Button>
          <Button
            disabled={busy || !valid || Boolean(maskFormat && !painted)}
            onClick={async () => {
              if (!img || !crop || !valid) return;
              setBusy(true);
              setError("");
              try {
                const canvas = document.createElement("canvas");
                canvas.width = crop.width;
                canvas.height = crop.height;
                const ctx = canvas.getContext("2d");
                if (!ctx) throw new Error("无法创建裁剪画布。");
                if (maskFormat) {
                  if (
                    !brush.current ||
                    !painted ||
                    canvas.width !== img.naturalWidth ||
                    canvas.height !== img.naturalHeight
                  )
                    throw new Error("蒙版尺寸必须与原图一致。");
                  paintMask(ctx, brush.current, maskFormat);
                } else {
                  ctx.drawImage(
                    img,
                    crop.x,
                    crop.y,
                    crop.width,
                    crop.height,
                    0,
                    0,
                    crop.width,
                    crop.height,
                  );
                }
                await onSave(
                  await pngFile(canvas, maskFormat ? "蒙版.png" : "裁剪.png"),
                  crop.width,
                  crop.height,
                );
                onClose();
              } catch (cause) {
                setError(sanitizeErrorMessage(cause, "处理图片失败，请重试。"));
                setBusy(false);
              }
            }}
          >
            {busy ? "正在提交…" : maskFormat ? "开始擦除" : "保存裁剪"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
