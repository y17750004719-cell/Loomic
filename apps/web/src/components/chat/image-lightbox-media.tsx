"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { localMediaUrl } from "../../lib/local-media-url";
import { getAssetUrl } from "../../lib/server-api";
import { ImageLightbox } from "./image-lightbox-viewer";

/* ------------------------------------------------------------------ */
/*  ChatImage — clickable thumbnail that opens lightbox                 */
/* ------------------------------------------------------------------ */

export const ChatImage = React.memo(function ChatImage({
  src,
  alt,
  className,
  assetId,
  accessToken,
}: {
  src: string;
  alt: string;
  className: string;
  assetId?: string;
  accessToken?: string;
}) {
  const [open, setOpen] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const sourceUrl = localMediaUrl(src, assetId);
  const [displaySrc, setDisplaySrc] = useState(sourceUrl);
  const refreshAttempted = useRef(false);

  const refreshSignedUrl = useCallback(async () => {
    if (!assetId || !accessToken) return false;
    try {
      const result = await getAssetUrl(accessToken, assetId);
      setDisplaySrc(result.url);
      setLoadError(false);
      return true;
    } catch {
      return false;
    }
  }, [accessToken, assetId]);

  useEffect(() => {
    refreshAttempted.current = false;
    setLoadError(false);
    setDisplaySrc(sourceUrl);
    if (assetId && accessToken) void refreshSignedUrl();
  }, [accessToken, assetId, refreshSignedUrl, sourceUrl]);

  if (loadError) {
    return (
      <div
        className={`${className} flex items-center justify-center bg-muted text-muted-foreground text-xs`}
        title="Image failed to load"
      >
        <svg
          aria-hidden="true"
          className="h-5 w-5 opacity-40"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
        >
          <path d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H3.75A1.5 1.5 0 0 0 2.25 6v12a1.5 1.5 0 0 0 1.5 1.5Z" />
        </svg>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        aria-label={alt}
        className={`${className} cursor-zoom-in border-0 bg-transparent p-0`}
        onClick={() => setOpen(true)}
      >
        <img
          src={displaySrc}
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
          onError={() => {
            if (!refreshAttempted.current && assetId && accessToken) {
              refreshAttempted.current = true;
              void refreshSignedUrl().then((refreshed) => {
                if (!refreshed) setLoadError(true);
              });
            } else {
              setLoadError(true);
            }
          }}
        />
      </button>
      {open && (
        <ImageLightbox
          src={displaySrc}
          alt={alt}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
});

/* ------------------------------------------------------------------ */
/*  ImagePill — inline pill for user-attached images                    */
/* ------------------------------------------------------------------ */

export const ImagePill = React.memo(function ImagePill({
  src,
  name,
  assetId,
  accessToken,
}: {
  src: string;
  name: string;
  assetId?: string;
  accessToken?: string;
}) {
  const [lightbox, setLightbox] = useState(false);
  const [preview, setPreview] = useState<{
    x: number;
    y: number;
    above: boolean;
  } | null>(null);
  const pillRef = useRef<HTMLButtonElement>(null);
  const sourceUrl = localMediaUrl(src, assetId);
  const [displaySrc, setDisplaySrc] = useState(sourceUrl);
  const [loadError, setLoadError] = useState(false);
  const refreshAttempted = useRef(false);

  useEffect(() => {
    setDisplaySrc(sourceUrl);
    setLoadError(false);
    refreshAttempted.current = false;
  }, [sourceUrl]);
  useEffect(() => {
    if (!preview) return;
    const close = () => setPreview(null);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [preview]);

  const handleImageError = useCallback(() => {
    if (refreshAttempted.current || !assetId || !accessToken) {
      setLoadError(true);
      return;
    }
    refreshAttempted.current = true;
    void getAssetUrl(accessToken, assetId)
      .then((result) => {
        setDisplaySrc(result.url);
        setLoadError(false);
      })
      .catch(() => setLoadError(true));
  }, [accessToken, assetId]);

  const handleMouseEnter = useCallback(() => {
    if (!pillRef.current) return;
    const rect = pillRef.current.getBoundingClientRect();
    const above = rect.top >= window.innerHeight - rect.bottom;
    setPreview({
      x: rect.left + rect.width / 2,
      y: above ? rect.top - 8 : rect.bottom + 8,
      above,
    });
  }, []);

  const handleMouseLeave = useCallback(() => setPreview(null), []);

  return (
    <>
      <button
        type="button"
        ref={pillRef}
        aria-label={name}
        onClick={() => setLightbox(true)}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onFocus={handleMouseEnter}
        onBlur={handleMouseLeave}
        className="inline-flex h-[22px] items-center gap-1 rounded-md border-[0.5px] border-muted-foreground px-1 align-middle text-foreground hover:bg-muted cursor-pointer mx-0.5"
      >
        <span className="inline-block relative h-3.5 w-3.5 shrink-0 overflow-hidden rounded-sm">
          {loadError ? (
            <ImageUnavailable />
          ) : (
            <img
              src={displaySrc}
              alt=""
              draggable={false}
              className="h-full w-full object-cover"
              onError={handleImageError}
            />
          )}
        </span>
        <span className="max-w-[100px] truncate text-[11px] leading-none text-foreground">
          {name}
        </span>
      </button>

      {/* Hover preview portal */}
      {preview &&
        !loadError &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[1500]"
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
              src={displaySrc}
              alt={name}
              className="max-h-[240px] max-w-[240px] rounded-lg border border-border object-contain bg-card shadow-xl"
            />
          </div>,
          document.body,
        )}

      {lightbox && (
        <ImageLightbox
          src={displaySrc}
          alt={name}
          onClose={() => setLightbox(false)}
        />
      )}
    </>
  );
});

function ImageUnavailable() {
  return (
    <span
      className="flex h-full w-full items-center justify-center bg-muted text-muted-foreground"
      aria-label="Image unavailable"
    >
      <svg
        aria-hidden="true"
        className="h-3.5 w-3.5 opacity-50"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      >
        <path d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H3.75A1.5 1.5 0 0 0 2.25 6v12a1.5 1.5 0 0 0 1.5 1.5Z" />
      </svg>
    </span>
  );
}
