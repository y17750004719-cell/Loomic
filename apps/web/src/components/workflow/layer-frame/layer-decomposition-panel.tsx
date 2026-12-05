import { Button } from "@/components/ui/button";
import { localMediaUrl } from "@/lib/local-media-url";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const bar =
  "nodrag nopan nowheel pointer-events-auto absolute z-20 flex items-center gap-2 rounded-xl border border-border bg-card/95 px-2 py-1.5 shadow-card backdrop-blur-lg";

export function LayerDecompositionPanel({
  assetId,
  left,
  top,
  width,
  height,
  modelName,
  settingsOpen,
  onSettings,
  onClose,
  onSubmit,
}: {
  assetId: string;
  left: number;
  top: number;
  width: number;
  height: number;
  modelName?: string | undefined;
  settingsOpen: boolean;
  onSettings: (trigger: HTMLElement) => void;
  onClose: () => void;
  onSubmit: (note: string) => void;
}) {
  const [note, setNote] = useState("");
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [imageError, setImageError] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const center = left + width / 2;
  const fit = natural.width
    ? Math.min(width / natural.width, height / natural.height)
    : 0;
  const tooLong = note.trim().length > 2000;
  const canSubmit =
    Boolean(modelName) && !tooLong && !settingsOpen && !imageError;

  useEffect(() => {
    textarea.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (settingsOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.keyCode === 229)
        return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [onClose, settingsOpen]);

  function submit() {
    if (canSubmit) onSubmit(note.trim());
  }

  return (
    <div
      className="pointer-events-none absolute inset-0"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <span hidden data-workflow-local-editor />
      <div
        className="nodrag nopan nowheel pointer-events-auto absolute grid place-items-center overflow-hidden rounded-xl bg-muted"
        style={{ left, top, width, height }}
      >
        <img
          src={localMediaUrl("", assetId)}
          alt="拆图层原图"
          draggable={false}
          style={{
            width: natural.width * fit,
            height: natural.height * fit,
          }}
          onLoad={({ currentTarget }) =>
            setNatural({
              width: currentTarget.naturalWidth,
              height: currentTarget.naturalHeight,
            })
          }
          onError={() => setImageError(true)}
        />
      </div>
      <section
        aria-label="拆图层执行栏"
        className={`${bar} w-max max-w-[95%] -translate-x-1/2 flex-wrap`}
        style={{ left: center, top: top + height + 8 }}
      >
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="关闭拆图层"
          title="关闭拆图层"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
        <span className="h-5 w-px bg-border" aria-hidden="true" />
        <span className="text-sm">{modelName ?? "未绑定模型"}</span>
        <Button
          size="sm"
          variant="ghost"
          onClick={(event) => onSettings(event.currentTarget)}
        >
          更改设置
        </Button>
        <textarea
          ref={textarea}
          aria-label="拆分说明（选填）"
          aria-invalid={tooLong || undefined}
          placeholder="描述怎么拆图层（选填，例如：只拆成背景和人物两层）"
          rows={2}
          className="min-w-0 rounded-md border bg-background px-2 py-1 text-sm"
          value={note}
          onChange={(event) => setNote(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing &&
              event.keyCode !== 229
            ) {
              event.preventDefault();
              submit();
            }
          }}
        />
        <Button size="sm" disabled={!canSubmit} onClick={submit}>
          拆图层
        </Button>
        {tooLong && (
          <span role="alert" className="text-sm text-destructive">
            描述最多 2000 字符。
          </span>
        )}
        {imageError && (
          <p role="alert" className="basis-full text-sm text-destructive">
            无法加载拆图层原图。
          </p>
        )}
      </section>
    </div>
  );
}
