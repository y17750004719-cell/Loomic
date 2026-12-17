import type { MjButton } from "./schema.js";
export function classifyMjButton(button: MjButton) {
  const text = `${button.label} ${button.customId}`;
  const deferredPhase2 = /zoom|pan|inpaint|vary.region|video|edit/i.test(text);
  const supported =
    !deferredPhase2 &&
    (/^(?:U[1-4]|V[1-4])$/i.test(button.label) ||
      /reroll|重抽|vary.*(?:subtle|strong)|upscale.*(?:subtle|creative|2x|4x)|upsample|variation/i.test(
        text,
      ) ||
      button.emoji === "🔄");
  return {
    supported,
    deferredPhase2,
    remix:
      supported &&
      (/^V[1-4]$/i.test(button.label) ||
        /variation|vary|reroll|重抽/i.test(text)),
    single: /^U[1-4]$/i.test(button.label) || /upsample|upscale/i.test(text),
  };
}
