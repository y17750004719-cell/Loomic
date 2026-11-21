import { assetPreviewUrl } from "@/lib/local-media-url";
import { type ComponentProps, useEffect, useRef, useState } from "react";

let observer: IntersectionObserver | undefined;
const callbacks = new WeakMap<Element, (visible: boolean) => void>();

export function WorkflowPreviewImage({
  assetId,
  fallback,
  size = 768,
  alt,
  ...props
}: Omit<ComponentProps<"img">, "src" | "ref" | "alt"> & {
  assetId: string;
  alt: string;
  fallback?: string | undefined;
  size?: 256 | 768;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    observer ??= new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          callbacks.get(entry.target)?.(entry.isIntersecting);
      },
      { rootMargin: "160px" },
    );
    const shared = observer;
    callbacks.set(element, setVisible);
    shared.observe(element);
    return () => {
      shared.unobserve(element);
      callbacks.delete(element);
    };
  }, []);
  return (
    <img
      {...props}
      alt={alt}
      ref={ref}
      decoding="async"
      src={visible ? assetPreviewUrl(assetId, size) : undefined}
      onError={(event) => {
        if (fallback && event.currentTarget.getAttribute("src") !== fallback) {
          event.currentTarget.src = fallback;
        } else props.onError?.(event);
      }}
    />
  );
}
