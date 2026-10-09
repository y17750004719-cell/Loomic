import { describe, expect, it } from "vitest";

import { LOOMIC_SYSTEM_PROMPT } from "./loomic-main.js";

describe("Loomic system prompt", () => {
  it("routes posters to one complete image generation prompt", () => {
    expect(LOOMIC_SYSTEM_PROMPT).toContain("只调用 generate_image");
    expect(LOOMIC_SYSTEM_PROMPT).toContain("标题、正文、精确文案");
    expect(LOOMIC_SYSTEM_PROMPT).toContain("不创建独立文字层、形状层");
    expect(LOOMIC_SYSTEM_PROMPT).not.toContain("inspect_canvas");
    expect(LOOMIC_SYSTEM_PROMPT).not.toContain("manipulate_canvas");
    expect(LOOMIC_SYSTEM_PROMPT).not.toContain("screenshot_canvas");
  });
});
