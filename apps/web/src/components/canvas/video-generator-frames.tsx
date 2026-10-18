import { Plus } from "lucide-react";
import { useCallback, useRef } from "react";

export type VideoFrame = { dataUrl: string; file: File };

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
  const frameButton = (
    label: string,
    frame: VideoFrame | null,
    input: React.RefObject<HTMLInputElement | null>,
  ) => (
    <button
      type="button"
      onClick={() => input.current?.click()}
      className="flex h-[68px] w-[56px] flex-col items-center justify-center gap-1 rounded-2xl bg-muted/60 transition-colors hover:bg-muted"
    >
      {frame ? (
        <img
          src={frame.dataUrl}
          alt={label}
          className="h-full w-full rounded-2xl object-cover"
        />
      ) : (
        <>
          <Plus className="h-4 w-4 text-muted-foreground" />
          <span className="text-[10px] text-muted-foreground">{label}</span>
        </>
      )}
    </button>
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
      {frameButton("首帧", props.firstFrame, firstInput)}
      <input
        ref={lastInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={upload(props.onLastFrame)}
      />
      {frameButton("尾帧", props.lastFrame, lastInput)}
    </div>
  );
}
