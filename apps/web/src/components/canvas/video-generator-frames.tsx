import { cn } from "@/lib/utils";
import { ImageUp, Plus } from "lucide-react";
import { type ComponentProps, type ReactNode, useRef } from "react";
import { imageReferenceSize } from "./generator-composer";

export function ImageInputThumbnail({
  label,
  imageUrl,
  kind = "video",
  className,
  ...props
}: ComponentProps<"button"> & {
  label: string;
  kind?: "image" | "video";
  imageUrl?: string | undefined;
}) {
  const Icon = kind === "image" ? ImageUp : Plus;
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={cn(
        "flex shrink-0 flex-col items-center justify-center gap-1 overflow-hidden bg-muted/60 text-muted-foreground transition-colors hover:bg-muted",
        kind === "image"
          ? `${imageReferenceSize} text-xs hover:text-foreground disabled:opacity-50`
          : "h-[68px] w-[56px] rounded-2xl text-[10px]",
        className,
      )}
      {...props}
    >
      {imageUrl ? (
        <img
          loading="lazy"
          decoding="async"
          src={imageUrl}
          alt={label}
          className="size-full object-cover"
        />
      ) : (
        <>
          <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span className="w-full truncate px-1 text-center">{label}</span>
        </>
      )}
    </button>
  );
}

function UploadVideoFrame({
  slot,
  onUpload,
  disabled,
}: {
  slot: "first" | "last";
  onUpload: (file: File, slot: "first" | "last") => void;
  disabled: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        disabled={disabled}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) onUpload(file, slot);
          event.currentTarget.value = "";
        }}
      />
      <ImageInputThumbnail
        label={slot === "first" ? "首帧" : "尾帧"}
        disabled={disabled}
        className="nodrag nopan nowheel disabled:opacity-50"
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={() => input.current?.click()}
      />
    </>
  );
}

export function VideoGeneratorFrames({
  firstFrame,
  lastFrame,
  references,
  disabled,
  onUpload,
}: {
  firstFrame: boolean;
  lastFrame: boolean;
  references: ReactNode;
  disabled: boolean;
  onUpload: (file: File, slot: "first" | "last") => void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 p-2 pb-0">
      {!firstFrame && (
        <UploadVideoFrame
          slot="first"
          onUpload={onUpload}
          disabled={disabled}
        />
      )}
      {references}
      {!lastFrame && (
        <UploadVideoFrame slot="last" onUpload={onUpload} disabled={disabled} />
      )}
    </div>
  );
}
