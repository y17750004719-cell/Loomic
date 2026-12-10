import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { sanitizeErrorMessage } from "@/lib/error-message";
import { localMediaUrl } from "@/lib/local-media-url";
import { type PointerEvent, useRef, useState } from "react";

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
  onClose,
  onSave,
}: {
  assetId: string;
  onClose: () => void;
  onSave: (file: File, width: number, height: number) => Promise<void>;
}) {
  const image = useRef<HTMLImageElement>(null);
  const start = useRef<Point>(null);
  const [crop, setCrop] = useState<Crop>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  function point(event: PointerEvent<HTMLDivElement>): Point | null {
    const box = event.currentTarget.getBoundingClientRect();
    const img = image.current;
    if (!img || box.width <= 0 || box.height <= 0) return null;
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
    if (!end) return;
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
        <DialogTitle>裁剪图片</DialogTitle>
        <DialogDescription>拖出裁剪框，或输入原图像素坐标。</DialogDescription>
        <div className="flex justify-center overflow-hidden rounded-md bg-muted">
          <div
            className="relative w-fit touch-none select-none cursor-crosshair"
            onPointerDown={(event) => {
              if (!ready || busy || start.current || event.button !== 0) return;
              start.current = point(event);
              if (!start.current) return;
              event.currentTarget.setPointerCapture(event.pointerId);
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
              alt="裁剪预览"
              draggable={false}
              className="pointer-events-none block max-h-[55vh] max-w-full"
              onError={() => setError("原图加载失败。")}
              onLoad={(event) => {
                const { naturalWidth: width, naturalHeight: height } =
                  event.currentTarget;
                if (width <= 0 || height <= 0) {
                  setReady(false);
                  setCrop(undefined);
                  setError("原图尺寸无效，无法裁剪。");
                  return;
                }
                setReady(true);
                setError("");
                setCrop({ x: 0, y: 0, width, height });
              }}
            />
            {crop && img && ready && (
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
        {crop && (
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
            disabled={busy || !valid}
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
                await onSave(
                  await pngFile(canvas, "裁剪.png"),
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
            {busy ? "正在提交…" : "保存裁剪"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
