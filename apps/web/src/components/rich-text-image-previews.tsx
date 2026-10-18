"use client";

import { createPortal } from "react-dom";

import { ImageLightbox } from "./chat/image-lightbox";

export type RichTextHoverPreview = {
  src: string;
  label: string;
  x: number;
  y: number;
  above: boolean;
};

export type RichTextLightboxState = { src: string; label: string };

export function RichTextImagePreviews({
  preview,
  lightbox,
  onCloseLightbox,
}: {
  preview: RichTextHoverPreview | null;
  lightbox: RichTextLightboxState | null;
  onCloseLightbox: () => void;
}) {
  return (
    <>
      {preview &&
        createPortal(
          <div
            role="tooltip"
            className="pointer-events-none fixed z-[1500] rounded-lg border border-border bg-card p-1.5 shadow-xl"
            style={{
              left: preview.x,
              top: preview.above ? preview.y : undefined,
              bottom: preview.above
                ? undefined
                : `${window.innerHeight - preview.y}px`,
              transform: preview.above
                ? "translate(-50%, -100%)"
                : "translate(-50%, 0)",
            }}
          >
            <img
              src={preview.src}
              alt={preview.label}
              className="max-h-[260px] max-w-[300px] rounded-md object-contain"
            />
          </div>,
          document.body,
        )}
      {lightbox && (
        <ImageLightbox
          src={lightbox.src}
          alt={lightbox.label}
          onClose={onCloseLightbox}
        />
      )}
    </>
  );
}
