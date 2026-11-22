import { AIMessage } from "@langchain/core/messages";
import { expect, it, vi } from "vitest";
import { loadServerEnv } from "../config/env.js";
import { eraseInstruction } from "./erase-instruction.js";

it("sends both images and the current note, and rejects empty or refused instructions", async () => {
  const invoke = vi
    .fn()
    .mockResolvedValueOnce(new AIMessage("  Remove the red circle.  "))
    .mockResolvedValueOnce(new AIMessage("  "))
    .mockResolvedValueOnce(
      new AIMessage({
        content: "Refused",
        additional_kwargs: { refusal: "blocked" },
      }),
    );
  const instruct = () =>
    eraseInstruction(
      loadServerEnv({}, {}),
      "clean",
      "marked",
      "Keep the floor",
      { invoke },
    );
  await expect(instruct()).resolves.toBe("Remove the red circle.");
  expect(invoke.mock.calls[0]?.[0][1].content).toEqual([
    { type: "text", text: "Optional user note: Keep the floor" },
    { type: "image_url", image_url: { url: "clean" } },
    { type: "image_url", image_url: { url: "marked" } },
  ]);
  await expect(instruct()).rejects.toThrow("未返回可用");
  await expect(instruct()).rejects.toThrow("未返回可用");
});
