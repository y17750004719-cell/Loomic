import type { ContentBlock, DraftMessage } from "@loomic/shared";

/** Keep the editor's inline order while deduplicating runtime image inputs. */
export function buildChatDraft(
  text: string,
  inlineBlocks: ContentBlock[],
  attachments: DraftMessage["attachments"] = [],
): DraftMessage {
  const contentBlocks: ContentBlock[] = inlineBlocks.length
    ? [...inlineBlocks]
    : text
      ? [{ type: "text", text }]
      : [];
  const imageIds = new Set(
    contentBlocks.flatMap((block) =>
      block.type === "image" ? [block.assetId] : [],
    ),
  );
  for (const attachment of attachments) {
    if (imageIds.has(attachment.assetId)) continue;
    imageIds.add(attachment.assetId);
    contentBlocks.push({ type: "image", ...attachment });
  }
  const seen = new Set<string>();
  return {
    text: contentBlocks
      .flatMap((block) => (block.type === "text" ? [block.text] : []))
      .join("")
      .trim(),
    contentBlocks,
    attachments: contentBlocks.flatMap((block) => {
      if (block.type !== "image" || seen.has(block.assetId)) return [];
      seen.add(block.assetId);
      const { type: _type, name, source, ...attachment } = block;
      return [
        {
          ...attachment,
          source: source === "generated" ? "canvas-ref" : source,
          ...(name ? { name } : {}),
        },
      ];
    }),
    mentions: contentBlocks.flatMap((block) => {
      if (block.type !== "mention") return [];
      const { type: _type, ...mention } = block;
      return [mention];
    }),
  };
}
