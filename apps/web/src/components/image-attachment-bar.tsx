"use client";

import { useState } from "react";
import type { ImageAttachmentState } from "../hooks/use-image-attachments";
import { ImageLightbox } from "./chat/image-lightbox";
import { SortableAttachmentStrip } from "./ui/motif/sortable-attachment-strip";

export function ImageAttachmentBar({
  attachments,
  onRemove,
  onRetry,
  onReorder,
  highlighted,
}: {
  attachments: ImageAttachmentState[];
  onRemove?: ((id: string) => void) | undefined;
  onRetry?: ((id: string) => void) | undefined;
  onReorder?: ((from: number, to: number) => void) | undefined;
  highlighted?: { id: string; revision: number } | undefined;
}) {
  const [previewId, setPreviewId] = useState<string>();
  const preview = attachments.find(({ id }) => id === previewId);
  return (
    <>
      <SortableAttachmentStrip
        highlighted={highlighted}
        onReorder={onReorder}
        items={attachments.map((item, index) => {
          const name = item.name ?? `图片 ${index + 1}`;
          return {
            id: item.id,
            src: item.preview || undefined,
            name,
            badge: index + 1,
            status: item.error
              ? "error"
              : item.uploading
                ? "uploading"
                : "ready",
            ...(item.error ? { title: item.error } : {}),
            ...(item.url && !item.error && !item.uploading
              ? { onPreview: () => setPreviewId(item.id) }
              : {}),
            ...(onRemove ? { onRemove: () => onRemove(item.id) } : {}),
            ...(onRetry && item.error && item.file
              ? { onRetry: () => onRetry(item.id) }
              : {}),
          };
        })}
      />
      {preview && (
        <ImageLightbox
          src={preview.url ?? preview.preview}
          alt={preview.name ?? "附件预览"}
          onClose={() => setPreviewId(undefined)}
        />
      )}
    </>
  );
}
