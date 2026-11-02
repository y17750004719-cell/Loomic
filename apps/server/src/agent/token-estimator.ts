import { AIMessage, type BaseMessage } from "@langchain/core/messages";

export const IMAGE_TOKEN_ESTIMATE = 1_844;

// shortcut: Token counts are estimates; use provider usage for billing and calibrate when changing models.
export function estimateTokens(value: unknown): number {
  const text =
    typeof value === "string" ? value : (JSON.stringify(value) ?? "");
  return Math.ceil((Buffer.byteLength(text, "utf8") / 4) * 1.1);
}

export function estimateMessageTokens(message: BaseMessage): number {
  const blocks =
    typeof message.content === "string"
      ? [{ type: "text", text: message.content }]
      : message.content;
  return (
    4 +
    blocks.reduce((sum, block) => {
      if (block.type === "image_url" || block.type === "image")
        return sum + IMAGE_TOKEN_ESTIMATE;
      return sum + estimateTokens(block);
    }, 0) +
    (AIMessage.isInstance(message) ? estimateTokens(message.tool_calls) : 0)
  );
}
