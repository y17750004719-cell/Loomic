import {
  type BaseMessage,
  type StoredMessage,
  mapStoredMessageToChatMessage,
} from "@langchain/core/messages";

/** Copy the message without losing LangChain's type, IDs or tool-call fields. */
export function withContent<Message extends BaseMessage>(
  message: Message,
  content: BaseMessage["content"],
): Message {
  const stored = message.toDict();
  return mapStoredMessageToChatMessage({
    ...stored,
    data: { ...stored.data, content },
  } as StoredMessage) as Message;
}

/** Older attachments remain discoverable through the scoped image catalog. */
export function convertImageReferences(
  messages: BaseMessage[],
  recentMessageCount = 0,
): BaseMessage[] {
  return messages.map((message, messageIndex) => {
    if (
      !Array.isArray(message.content) ||
      messageIndex >= messages.length - recentMessageCount
    )
      return message;
    const text = message.content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("\n");
    const assetIds = [
      ...text.matchAll(/<image\s[^>]*asset_id="([^"]+)"/g),
    ].flatMap((match) => (match[1] ? [match[1]] : []));
    let ordinal = 0;
    let changed = false;
    const content = message.content.map((block) => {
      if (block.type !== "image_url" && block.type !== "image") return block;
      const assetId =
        typeof block.assetId === "string" ? block.assetId : assetIds[ordinal];
      ordinal++;
      // Unknown legacy pixels have no recoverable ID: keep them instead of destroying data.
      if (!assetId) return block;
      changed = true;
      return {
        type: "text" as const,
        text: `[Image: ${assetId}] Use list_images and view_images to inspect this historical image.`,
      };
    });
    return changed ? withContent(message, content) : message;
  });
}
