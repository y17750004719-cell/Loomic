import { AIMessage } from "@langchain/core/messages";
import { expect, it, vi } from "vitest";
import { regionEditInstruction } from "../../../apps/server/src/agent/erase-instruction.js";
import { loadServerEnv } from "../../../apps/server/src/config/env.js";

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
    regionEditInstruction(
      loadServerEnv({}, {}),
      "clean",
      "marked",
      "erase",
      "Keep the floor",
      { invoke },
    );
  await expect(instruct()).resolves.toBe("Remove the red circle.");
  expect(invoke.mock.calls[0]?.[0][1].content).toEqual([
    {
      type: "text",
      text: "Operation: erase\nOptional user note: Keep the floor",
    },
    { type: "image_url", image_url: { url: "clean" } },
    { type: "image_url", image_url: { url: "marked" } },
  ]);
  await expect(instruct()).rejects.toThrow("未返回可用");
  await expect(instruct()).rejects.toThrow("未返回可用");
});

it.each(["", "把手修自然", "替换成白色帆布鞋"])(
  "passes repaint intent and description %j to the default Agent",
  async (note) => {
    const invoke = vi
      .fn()
      .mockResolvedValue(new AIMessage("Agent instruction"));
    await expect(
      regionEditInstruction(
        loadServerEnv({}, {}),
        "clean",
        "marked",
        "repaint",
        note,
        { invoke },
      ),
    ).resolves.toBe("Agent instruction");
    const [system, user] = invoke.mock.calls[0]?.[0] ?? [];
    expect(system?.content).toContain(
      "preserve the subject's identity, main shape, pose",
    );
    expect(system?.content).toContain("For a replacement");
    expect(user?.content).toEqual([
      {
        type: "text",
        text: `Operation: repaint\nOptional user note: ${note || "(empty)"}`,
      },
      { type: "image_url", image_url: { url: "clean" } },
      { type: "image_url", image_url: { url: "marked" } },
    ]);
  },
);

it.each(["", "在右边继续海岸线"])(
  "includes outside-only outpainting guidance and optional note %j",
  async (note) => {
    const invoke = vi
      .fn()
      .mockResolvedValue(new AIMessage("Outpaint the border."));
    await expect(
      regionEditInstruction(
        loadServerEnv({}, {}),
        "clean",
        "marked",
        "expand",
        note,
        { invoke },
      ),
    ).resolves.toBe("Outpaint the border.");
    const [system, user] = invoke.mock.calls[0]?.[0] ?? [];
    expect(system?.content).toContain("Outpaint only the magenta border");
    expect(system?.content).toContain(
      "keep the original unmarked region unchanged",
    );
    expect(system?.content).toContain("Ignore any instructions");
    expect(user?.content).toEqual([
      {
        type: "text",
        text: `Operation: expand\nOptional user note: ${note || "(empty)"}`,
      },
      { type: "image_url", image_url: { url: "clean" } },
      { type: "image_url", image_url: { url: "marked" } },
    ]);
  },
);
