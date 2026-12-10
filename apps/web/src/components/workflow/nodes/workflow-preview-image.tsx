import { assetPreviewUrl, localMediaUrl } from "@/lib/local-media-url";
import {
  type ComponentProps,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  type PreviewQuality,
  previewQuality,
  queuePreviewUpgrade,
} from "../utils/preview-quality";
import { WorkflowCanvasContext } from "../workflow-context";

let observer: IntersectionObserver | undefined;
const callbacks = new WeakMap<Element, (visible: boolean) => void>();

function observeVisibility(
  element: Element,
  onVisibility: (visible: boolean) => void,
) {
  if (typeof IntersectionObserver === "undefined") {
    onVisibility(true);
    return;
  }
  if (!observer) {
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          callbacks.get(entry.target)?.(entry.isIntersecting);
      },
      { rootMargin: "160px" },
    );
  }
  const shared = observer;
  callbacks.set(element, onVisibility);
  shared.observe(element);
  return () => {
    shared.unobserve(element);
    callbacks.delete(element);
  };
}

export function WorkflowPreviewImage({
  assetId,
  mimeType,
  size = 768,
  adaptive,
  imageWidth,
  imageHeight,
  alt,
  ...props
}: Omit<ComponentProps<"img">, "src" | "ref" | "alt"> & {
  assetId: string;
  mimeType?: string | undefined;
  alt: string;
  size?: 256 | 768;
  adaptive?: boolean;
  imageWidth?: number;
  imageHeight?: number;
}) {
  const quality = useContext(WorkflowCanvasContext)?.previewQuality;
  const ref = useRef<HTMLImageElement>(null);
  const loaded = useRef<() => void>(undefined);
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const svg = mimeType === "image/svg+xml";
    if (svg || !adaptive || !quality)
      return observeVisibility(element, (visible) =>
        setSrc(
          visible
            ? svg
              ? localMediaUrl("", assetId)
              : assetPreviewUrl(assetId, size)
            : undefined,
        ),
      );

    const url = (tier: PreviewQuality) => assetPreviewUrl(assetId, tier);
    let near = false;
    let ready = false;
    let current: PreviewQuality | undefined;
    let failed: PreviewQuality | undefined;
    let pending:
      | { tier: PreviewQuality; remove?: (() => void) | undefined }
      | undefined;
    let dimensions =
      imageWidth && imageHeight
        ? { width: imageWidth, height: imageHeight }
        : undefined;
    let originalLongEdge = dimensions
      ? Math.max(dimensions.width, dimensions.height)
      : undefined;
    const cancel = () => {
      pending?.remove?.();
      pending = undefined;
      failed = undefined;
    };
    const refresh = () => {
      if (current && (!ready || quality.moving)) return;
      const box = element.getBoundingClientRect();
      const canvas = element.closest(".react-flow")?.getBoundingClientRect();
      const left = canvas?.left ?? 0;
      const top = canvas?.top ?? 0;
      const right = Math.min(
        canvas?.right ?? Number.POSITIVE_INFINITY,
        window.innerWidth,
      );
      const bottom = Math.min(
        canvas?.bottom ?? Number.POSITIVE_INFINITY,
        window.innerHeight,
      );
      const visible =
        near &&
        box.right > left &&
        box.left < right &&
        box.bottom > top &&
        box.top < bottom;
      let next = previewQuality(
        box,
        window.devicePixelRatio,
        dimensions,
        originalLongEdge,
      );
      if (!current) {
        if (!near) return;
        current = next === 256 ? 256 : size;
        setSrc(url(current));
        return;
      }
      if (!visible) next = current === 256 ? 256 : 768;
      if (next === pending?.tier) return;
      pending?.remove?.();
      pending = undefined;
      if (next === current || next === failed) return;
      failed = undefined;
      const request = {
        tier: next,
        remove: undefined as (() => void) | undefined,
      };
      pending = request;
      const run = async () => {
        try {
          const image = new Image();
          image.src = url(next);
          await image.decode();
          if (pending === request) {
            current = next;
            setSrc(image.src);
          }
        } catch {
          if (pending === request) failed = next;
        } finally {
          if (pending === request) pending = undefined;
        }
      };
      if (next < current) void run();
      else
        request.remove = queuePreviewUpgrade({
          distance: Math.hypot(
            (box.left + box.right - left - right) / 2,
            (box.top + box.bottom - top - bottom) / 2,
          ),
          run,
        });
    };
    loaded.current = () => {
      const { naturalWidth: width, naturalHeight: height } = element;
      if (
        !current ||
        !width ||
        !height ||
        element.getAttribute("src") !== url(current)
      )
        return;
      ready = true;
      dimensions = { width, height };
      const edge = Math.max(width, height);
      if (edge !== current) originalLongEdge = edge;
      refresh();
    };
    const unsubscribe = quality.subscribe({ refresh, cancel });
    const unobserve = observeVisibility(element, (visible) => {
      near = visible;
      refresh();
    });
    return () => {
      cancel();
      unsubscribe();
      unobserve?.();
      loaded.current = undefined;
    };
  }, [adaptive, assetId, imageHeight, imageWidth, mimeType, quality, size]);

  return (
    <img
      {...props}
      alt={alt}
      ref={ref}
      decoding="async"
      src={src}
      onLoad={(event) => {
        loaded.current?.();
        props.onLoad?.(event);
      }}
    />
  );
}
