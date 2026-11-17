// image-inline-block.tsx - Display and remove inline images

import React from "react";
import type { RichTextImage } from "./rich-text-dom";

interface ImageInlineBlockProps {
  image: RichTextImage;
  onRemove: (imageId: string) => void;
  draggable?: boolean;
  onDragStart?: () => void;
  onDragEnd?: () => void;
}

export const ImageInlineBlock = React.memo<ImageInlineBlockProps>(
  ({ image, onRemove, draggable = false, onDragStart, onDragEnd }) => {
    return (
      <div
        className="inline-block relative mx-1 my-1 group"
        draggable={draggable}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        data-image-id={image.id}
      >
        <img
          src={image.url}
          alt={image.name || "Inline image"}
          className="h-8 w-8 rounded object-cover"
        />

        {image.uploading && (
          <div className="absolute inset-0 bg-black/50 flex items-center justify-center rounded">
            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {image.error && (
          <div className="absolute inset-0 bg-red-500/80 flex items-center justify-center rounded dark:bg-card/95">
            <span className="text-white text-xs dark:text-destructive">!</span>
          </div>
        )}

        <button
          type="button"
          onClick={() => onRemove(image.id)}
          className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white rounded-full text-xs opacity-0 group-hover:opacity-100 transition-opacity dark:bg-destructive dark:text-background"
          aria-label="Remove image"
        >
          ×
        </button>
      </div>
    );
  },
);

ImageInlineBlock.displayName = "ImageInlineBlock";
