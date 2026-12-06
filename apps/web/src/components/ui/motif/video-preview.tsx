"use client";

import { cn } from "@/lib/utils";
import { Pause, Play } from "lucide-react";
import { type PointerEvent, memo, useEffect, useRef, useState } from "react";

const controls = "nodrag nopan nowheel";
const stop = (event: React.SyntheticEvent) => event.stopPropagation();

export function formatVideoPreviewTime(seconds: number) {
  const tenths = Math.floor(Math.max(0, seconds) * 10);
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, "0")}.${tenths % 10}`;
}

const frameCount = 6;
const Frames = memo(function Frames({ src }: { src: string }) {
  const frames = useRef<(HTMLCanvasElement | null)[]>([]);
  useEffect(() => {
    const probe = document.createElement("video");
    probe.muted = true;
    probe.preload = "auto";
    let index = 0;
    let released = false;

    function release() {
      if (released) return;
      released = true;
      probe.removeEventListener("loadedmetadata", seek);
      probe.removeEventListener("seeked", capture);
      probe.removeEventListener("error", release);
      probe.removeAttribute("src");
      probe.load();
    }

    function seek() {
      if (!Number.isFinite(probe.duration) || probe.duration <= 0) {
        release();
        return;
      }
      probe.currentTime = ((index + 0.5) / frameCount) * probe.duration;
    }

    function capture() {
      const canvas = frames.current[index];
      try {
        if (canvas)
          canvas
            .getContext("2d")
            ?.drawImage(probe, 0, 0, canvas.width, canvas.height);
      } catch {
        release();
        return;
      }
      index++;
      if (index === frameCount) release();
      else seek();
    }

    probe.addEventListener("loadedmetadata", seek);
    probe.addEventListener("seeked", capture);
    probe.addEventListener("error", release);
    probe.src = src;
    return release;
  }, [src]);

  return (
    <span
      className="pointer-events-none absolute inset-0 grid grid-cols-6"
      aria-hidden="true"
    >
      {Array.from({ length: frameCount }, (_, index) => (
        <canvas
          // biome-ignore lint/suspicious/noArrayIndexKey: these positions are fixed filmstrip slots.
          key={index}
          ref={(element) => {
            frames.current[index] = element;
          }}
          className="h-full w-full object-cover"
          width={144}
          height={80}
        />
      ))}
    </span>
  );
});

function VideoPreviewPlayButton({
  playing,
  onClick,
  overlay,
}: {
  playing: boolean;
  onClick: () => void;
  overlay?: boolean;
}) {
  const Icon = playing ? Pause : Play;
  return (
    <button
      type="button"
      aria-label={
        playing ? "暂停视频" : overlay ? "播放视频" : "从当前位置播放"
      }
      className={cn(
        controls,
        "grid shrink-0 place-items-center rounded-full bg-background/85 text-foreground hover:bg-background focus-visible:outline focus-visible:outline-ring",
        overlay
          ? "absolute left-1/2 top-1/2 size-10 -translate-x-1/2 -translate-y-1/2 shadow-card"
          : "size-6",
      )}
      onClick={(event) => {
        stop(event);
        onClick();
      }}
      onPointerDown={stop}
      onMouseDown={stop}
    >
      <Icon className={overlay ? "size-4" : "size-3"} aria-hidden="true" />
    </button>
  );
}

function VideoPreviewFilmstrip({
  src,
  time,
  duration,
  seek,
}: {
  src: string;
  time: number;
  duration: number;
  seek: (time: number) => void;
}) {
  const pointer = useRef<number | null>(null);
  function seekAt(event: PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    if (width > 0) seek(((event.clientX - left) / width) * duration);
  }

  return (
    <div
      role="slider"
      aria-label="视频进度"
      aria-valuemin={0}
      aria-valuemax={duration}
      aria-valuenow={Math.min(time, duration)}
      aria-valuetext={formatVideoPreviewTime(time)}
      tabIndex={0}
      className={cn(
        controls,
        "relative h-full min-w-0 flex-1 touch-none cursor-ew-resize overflow-hidden rounded-md bg-muted/80 focus-visible:outline focus-visible:outline-ring",
      )}
      onMouseDown={stop}
      onClick={stop}
      onPointerDown={(event) => {
        stop(event);
        if (event.button !== 0) return;
        pointer.current = event.pointerId;
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        seekAt(event);
      }}
      onPointerMove={(event) => {
        if (pointer.current === event.pointerId) seekAt(event);
      }}
      onLostPointerCapture={() => {
        pointer.current = null;
      }}
      onPointerUp={() => {
        pointer.current = null;
      }}
      onPointerCancel={() => {
        pointer.current = null;
      }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 5 : 1;
        switch (event.key) {
          case "ArrowLeft":
            seek(time - step);
            break;
          case "ArrowRight":
            seek(time + step);
            break;
          case "Home":
            seek(0);
            break;
          case "End":
            seek(duration);
            break;
          default:
            return;
        }
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <Frames src={src} />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 border-r-2 border-white bg-black/25"
        style={{
          width: `${duration > 0 ? Math.min(1, time / duration) * 100 : 0}%`,
        }}
      />
    </div>
  );
}

export function VideoPreview({
  src,
  ...props
}: {
  src: string;
  selected?: boolean | undefined;
  className?: string;
}) {
  return <VideoPreviewScreen key={src} src={src} {...props} />;
}

function VideoPreviewScreen({
  src,
  selected,
  className,
}: {
  src: string;
  selected?: boolean | undefined;
  className?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [hovered, setHovered] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const [visible, setVisible] = useState(
    typeof IntersectionObserver === "undefined",
  );
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [surfaceFailed, setSurfaceFailed] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  const showControls = selected || hovered || engaged || playing;
  const controlsVisible = showControls && visible && !surfaceFailed;
  if (controlsVisible && !everOpened) setEverOpened(true);

  useEffect(() => {
    if (
      !root.current ||
      !showControls ||
      typeof IntersectionObserver === "undefined"
    )
      return;
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(Boolean(entry?.isIntersecting)),
    );
    observer.observe(root.current);
    return () => observer.disconnect();
  }, [showControls]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    function tick() {
      if (video.current) setTime(video.current.currentTime);
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  function toggle() {
    const media = video.current;
    if (!media || surfaceFailed) return;
    setEngaged(true);
    if (media.paused) void media.play()?.catch(() => {});
    else media.pause();
  }

  function seek(next: number) {
    const media = video.current;
    if (!media || duration <= 0) return;
    media.currentTime = Math.max(0, Math.min(duration, next));
    setTime(media.currentTime);
  }

  function readDuration(media: HTMLVideoElement) {
    setDuration(Number.isFinite(media.duration) ? media.duration : 0);
  }

  return (
    <div
      ref={root}
      className={cn("relative size-full overflow-hidden", className)}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      {/* biome-ignore lint/a11y/useMediaCaption: canvas output is user-generated and may have no caption track. */}
      <video
        ref={video}
        src={src}
        playsInline
        aria-label="生成视频预览"
        preload={showControls ? "metadata" : "none"}
        className="size-full object-contain"
        onLoadedMetadata={(event) => readDuration(event.currentTarget)}
        onDurationChange={(event) => readDuration(event.currentTarget)}
        onTimeUpdate={(event) => {
          if (!event.currentTarget.seeking)
            setTime(event.currentTarget.currentTime);
        }}
        onPlaying={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => {
          setPlaying(false);
          setSurfaceFailed(true);
        }}
      />
      {!playing && !surfaceFailed && (
        <VideoPreviewPlayButton playing={false} onClick={toggle} overlay />
      )}
      {everOpened && (
        // biome-ignore lint/a11y/useKeyWithClickEvents: this boundary only stops bubbling from the controls.
        <div
          className={cn(
            controls,
            "absolute inset-x-1 bottom-1 h-10 items-center gap-1 rounded-lg bg-background/85 p-1 text-foreground",
            controlsVisible ? "flex" : "hidden",
          )}
          onPointerDown={stop}
          onMouseDown={stop}
          onClick={stop}
        >
          <VideoPreviewPlayButton playing={playing} onClick={toggle} />
          <VideoPreviewFilmstrip
            src={src}
            time={time}
            duration={duration}
            seek={seek}
          />
          <span className="pointer-events-none px-0.5 font-mono text-[9px] tabular-nums">
            {formatVideoPreviewTime(time)}
          </span>
        </div>
      )}
    </div>
  );
}
