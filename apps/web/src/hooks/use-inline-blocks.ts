// use-inline-blocks.ts - Manage Mention Pills and Images insertion/deletion/serialization

import type { ContentBlock, MessageMention } from "@loomic/shared";
import { useCallback, useState } from "react";
import {
  appendBlocks,
  type RichTextImage,
} from "../components/rich-text-dom";

export type { RichTextImage } from "../components/rich-text-dom";

/** Serialize the editor's actual child order; arrays must never be concatenated. */
export function serializeInlineBlocks(
  root: HTMLDivElement | null,
  mentions: readonly MessageMention[],
): ContentBlock[] {
  const blocks: ContentBlock[] = [];
  if (root) {
    for (const node of Array.from(root.childNodes)) appendBlocks(node, blocks, [...mentions]);
  }
  return blocks;
}

export interface UseInlineBlocksReturn {
  mentions: MessageMention[];
  images: RichTextImage[];

  insertMention: (mention: MessageMention) => void;
  removeMention: (mentionId: string) => void;

  insertImage: (image: RichTextImage) => void;
  removeImage: (imageId: string) => void;

  getMentions: () => MessageMention[];
  getInlineBlocks: (root?: HTMLDivElement | null) => ContentBlock[];

  clearAll: () => void;
}

export function useInlineBlocks(
  onChange?: (blocks: ContentBlock[]) => void,
  onMentionsChange?: (mentions: MessageMention[]) => void,
): UseInlineBlocksReturn {
  const [mentions, setMentions] = useState<MessageMention[]>([]);
  const [images, setImages] = useState<RichTextImage[]>([]);

  const notifyChange = useCallback(
    (root?: HTMLDivElement | null) => {
      onChange?.(serializeInlineBlocks(root ?? null, mentions));
    },
    [mentions, onChange],
  );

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

  const getInlineBlocks = useCallback(
    (root?: HTMLDivElement | null): ContentBlock[] =>
      serializeInlineBlocks(root ?? null, mentions),
    [mentions],
  );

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
