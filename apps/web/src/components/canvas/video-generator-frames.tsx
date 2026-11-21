import { cn } from "@/lib/utils";
import { ImageUp, Plus } from "lucide-react";
import { type ComponentProps, useCallback, useRef } from "react";
import { imageReferenceSize } from "./generator-composer";

export type VideoFrame = { dataUrl: string; file: File };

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

export function VideoGeneratorFrames(props: {
  firstFrame: VideoFrame | null;
  lastFrame: VideoFrame | null;
  onFirstFrame: (frame: VideoFrame | null) => void;
  onLastFrame: (frame: VideoFrame | null) => void;
}) {
  const firstInput = useRef<HTMLInputElement>(null);
  const lastInput = useRef<HTMLInputElement>(null);
  const upload = useCallback(
    (onFrame: (frame: VideoFrame | null) => void) =>
      (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === "string") {
            onFrame({ dataUrl: reader.result, file });
          }
        };
        reader.readAsDataURL(file);
        event.target.value = "";
      },
    [],
  );

  return (
    <div className="flex gap-2 p-2 pb-0">
      <input
        ref={firstInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={upload(props.onFirstFrame)}
      />
      <ImageInputThumbnail
        label="首帧"
        imageUrl={props.firstFrame?.dataUrl}
        onClick={() => firstInput.current?.click()}
      />
      <input
        ref={lastInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={upload(props.onLastFrame)}
      />
      <ImageInputThumbnail
        label="尾帧"
        imageUrl={props.lastFrame?.dataUrl}
        onClick={() => lastInput.current?.click()}
      />
    </div>
  );
}
