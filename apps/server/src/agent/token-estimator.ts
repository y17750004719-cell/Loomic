import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import type { ModelContext } from "@loomic/shared";
import sharp from "sharp";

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

/** These are model-family heuristics, not billing formulas for compatible gateways. */
export function estimateImageTokens(
  width?: number,
  height?: number,
  mode: ModelContext["imageTokenCalculation"] = "fixed",
  detail?: string,
) {
  if (!width || !height || mode === "fixed") return IMAGE_TOKEN_ESTIMATE;
  if (mode === "gemini-tiles") {
    if (width <= 384 && height <= 384) return 258;
    return Math.ceil(width / 768) * Math.ceil(height / 768) * 258;
  }
  if (detail === "low") return 85;
  const fit = Math.min(1, 2048 / Math.max(width, height));
  const scale = Math.min(1, 768 / (Math.min(width, height) * fit));
  return (
    85 +
    170 *
      Math.ceil((width * fit * scale) / 512) *
      Math.ceil((height * fit * scale) / 512)
  );
}

// Image metadata is read only for inline request pixels; URLs are never fetched to count tokens.
export async function estimateRequestMessage(
  message: BaseMessage,
  profile: ModelContext,
): Promise<number> {
  let tokens = estimateMessageTokens(message);
  if (!Array.isArray(message.content)) return tokens;
  for (const block of message.content) {
    if (block.type !== "image_url" && block.type !== "image") continue;
    const image = block.image_url;
    const info =
      typeof image === "object" && image !== null
        ? (image as { url?: string; detail?: string })
        : {};
    const url = typeof image === "string" ? image : info.url;
    if (!url?.startsWith("data:image/") || !profile.imageTokenCalculation)
      continue;
    try {
      const metadata = await sharp(
        Buffer.from(url.slice(url.indexOf(",") + 1), "base64"),
        { limitInputPixels: 64 * 1024 * 1024 },
      ).metadata();
      tokens +=
        estimateImageTokens(
          metadata.width,
          metadata.height,
          profile.imageTokenCalculation,
          info.detail,
        ) - IMAGE_TOKEN_ESTIMATE;
    } catch {
      // Invalid/unsupported pixels keep the conservative generic estimate; provider validation is unchanged.
    }
  }
  return tokens;
}
