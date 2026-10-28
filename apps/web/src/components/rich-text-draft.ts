import type { ContentBlock, MessageMention } from "@loomic/shared";
import { createImageNode, createMentionNode } from "./rich-text-dom";

/** Rebuild with DOM factories so text stays inert and inline order is preserved. */
export function restoreInlineBlocks(
  root: HTMLDivElement,
  blocks: ContentBlock[],
) {
  const mentions: MessageMention[] = [];
  const fragment = document.createDocumentFragment();
  for (const block of blocks) {
    if (block.type === "text")
      fragment.append(document.createTextNode(block.text));
    if (block.type === "image")
      fragment.append(
        createImageNode({
          id: crypto.randomUUID(),
          assetId: block.assetId,
          url: block.url,
          mimeType: block.mimeType,
          source: block.source === "generated" ? "canvas-ref" : block.source,
          ...(block.name ? { name: block.name } : {}),
        }),
      );
    if (block.type === "mention") {
      const { type: _type, ...mention } = block;
      mentions.push(mention);
      fragment.append(createMentionNode(mention));
    }
  }
  root.replaceChildren(fragment);
  return mentions;
}
