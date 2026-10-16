// rich-text-editor-content.tsx - Contenteditable rendering with Pills and Images

import React, { useCallback } from "react";
import type { MessageMention } from "@loomic/shared";
import type { RichTextImage } from "../hooks/use-inline-blocks";
import { MentionPill } from "./chat/mention-pill";
import { ImageInlineBlock } from "./image-inline-block";

interface RichTextEditorContentProps {
  editorRef: React.RefObject<HTMLDivElement | null>;
  placeholder?: string | undefined;
  mentions: MessageMention[];
  images: RichTextImage[];
  onInput: (e: React.FormEvent<HTMLDivElement>) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  onPaste: (e: React.ClipboardEvent) => void;
  onRemoveMention: (mentionId: string) => void;
  onRemoveImage: (imageId: string) => void;
  disabled?: boolean | undefined;
}

export const RichTextEditorContent = React.memo<RichTextEditorContentProps>(
  ({
    editorRef,
    placeholder = "Type @ to mention or / for commands...",
    mentions,
    images,
    onInput,
    onKeyDown,
    onPaste,
    onRemoveMention,
    onRemoveImage,
    disabled = false,
  }) => {
    // Wrap MentionPill with removal button
    const handleRemoveMention = useCallback(
      (mentionId: string) => (e: React.MouseEvent) => {
        e.preventDefault();
        onRemoveMention(mentionId);
      },
      [onRemoveMention]
    );

    return (
      <div className="relative">
        {/* Pills area */}
        {(mentions.length > 0 || images.length > 0) && (
          <div className="flex flex-wrap gap-2 mb-2 p-2 bg-gray-50 dark:bg-gray-800 rounded">
            {mentions.map((mention) => (
              <div key={mention.id} className="relative group">
                <MentionPill mention={mention} />
                {/* Remove button overlay */}
                <button
                  type="button"
                  onClick={handleRemoveMention(mention.id)}
                  className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white rounded-full opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-xs"
                  aria-label="Remove mention"
                >
                  ×
                </button>
              </div>
            ))}

            {images.map((image) => (
              <ImageInlineBlock
                key={image.id}
                image={image}
                onRemove={onRemoveImage}
              />
            ))}
          </div>
        )}

        {/* Contenteditable editor */}
        <div
          ref={editorRef}
          contentEditable={!disabled}
          className="min-h-[60px] px-3 py-2 rounded border border-gray-300 dark:border-gray-600 focus:outline-none focus:ring-2 focus:ring-blue-500"
          onInput={onInput}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          data-placeholder={placeholder}
          suppressContentEditableWarning
        />
      </div>
    );
  }
);

RichTextEditorContent.displayName = "RichTextEditorContent";
