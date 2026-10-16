// use-inline-blocks.ts - Manage Mention Pills and Images insertion/deletion/serialization

import type { ContentBlock, MessageMention } from "@loomic/shared";
import { useState, useCallback } from "react";

export type RichTextImage = {
  id: string;
  assetId?: string;
  url: string;
  mimeType: string;
  source: "upload" | "canvas-ref";
  name?: string;
  uploading?: boolean;
  error?: string;
  managed?: boolean;
};

export interface UseInlineBlocksReturn {
  mentions: MessageMention[];
  images: RichTextImage[];

  insertMention: (mention: MessageMention) => void;
  removeMention: (mentionId: string) => void;

  insertImage: (image: RichTextImage) => void;
  removeImage: (imageId: string) => void;

  getMentions: () => MessageMention[];
  getInlineBlocks: () => ContentBlock[];

  clearAll: () => void;
}

export function useInlineBlocks(
  onChange?: (blocks: ContentBlock[]) => void,
  onMentionsChange?: (mentions: MessageMention[]) => void
): UseInlineBlocksReturn {
  const [mentions, setMentions] = useState<MessageMention[]>([]);
  const [images, setImages] = useState<RichTextImage[]>([]);

  const notifyChange = useCallback(() => {
    const blocks: ContentBlock[] = [
      ...mentions.map((m): ContentBlock => {
        if (m.mentionType === "image-model") {
          return { type: "mention", mentionType: "image-model", id: m.id, label: m.label };
        } else if (m.mentionType === "brand-kit-asset") {
          return {
            type: "mention",
            mentionType: "brand-kit-asset",
            id: m.id,
            label: m.label,
            assetType: m.assetType,
            textContent: m.textContent,
            fileUrl: m.fileUrl,
          };
        } else {
          return {
            type: "mention",
            mentionType: "skill",
            id: m.id,
            label: m.label,
            slug: m.slug,
          };
        }
      }),
      ...images.map((img): ContentBlock => ({
        type: "image",
        assetId: img.assetId || "",
        url: img.url,
        mimeType: img.mimeType,
        source: img.source,
        name: img.name,
      })),
    ];
    onChange?.(blocks);
  }, [mentions, images, onChange]);

  const insertMention = useCallback(
    (mention: MessageMention) => {
      setMentions((prev) => {
        const newMentions = [...prev, mention];
        onMentionsChange?.(newMentions);
        return newMentions;
      });
      notifyChange();
    },
    [notifyChange, onMentionsChange]
  );

  const removeMention = useCallback(
    (mentionId: string) => {
      setMentions((prev) => {
        const newMentions = prev.filter((m) => m.id !== mentionId);
        onMentionsChange?.(newMentions);
        return newMentions;
      });
      notifyChange();
    },
    [notifyChange, onMentionsChange]
  );

  const insertImage = useCallback(
    (image: RichTextImage) => {
      setImages((prev) => [...prev, image]);
      notifyChange();
    },
    [notifyChange]
  );

  const removeImage = useCallback(
    (imageId: string) => {
      setImages((prev) => prev.filter((img) => img.id !== imageId));
      notifyChange();
    },
    [notifyChange]
  );

  const getMentions = useCallback(() => mentions, [mentions]);

  const getInlineBlocks = useCallback((): ContentBlock[] => {
    return [
      ...mentions.map((m): ContentBlock => {
        if (m.mentionType === "image-model") {
          return { type: "mention", mentionType: "image-model", id: m.id, label: m.label };
        } else if (m.mentionType === "brand-kit-asset") {
          return {
            type: "mention",
            mentionType: "brand-kit-asset",
            id: m.id,
            label: m.label,
            assetType: m.assetType,
            textContent: m.textContent,
            fileUrl: m.fileUrl,
          };
        } else {
          return {
            type: "mention",
            mentionType: "skill",
            id: m.id,
            label: m.label,
            slug: m.slug,
          };
        }
      }),
      ...images.map((img): ContentBlock => ({
        type: "image",
        assetId: img.assetId || "",
        url: img.url,
        mimeType: img.mimeType,
        source: img.source,
        name: img.name,
      })),
    ];
  }, [mentions, images]);

  const clearAll = useCallback(() => {
    setMentions([]);
    setImages([]);
    onMentionsChange?.([]);
    onChange?.([]);
  }, [onChange, onMentionsChange]);

  return {
    mentions,
    images,
    insertMention,
    removeMention,
    insertImage,
    removeImage,
    getMentions,
    getInlineBlocks,
    clearAll,
  };
}
