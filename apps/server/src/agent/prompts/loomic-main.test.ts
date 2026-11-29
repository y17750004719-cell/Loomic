import { describe, expect, it } from "vitest";

import { LOOMIC_SYSTEM_PROMPT } from "./loomic-main.js";

describe("Loomic system prompt", () => {
  it("finds and views old images on demand without requiring manual selection", () => {
    expect(LOOMIC_SYSTEM_PROMPT).toContain(
      "先 list_images 找到需要的图片，再 view_images 查看",
    );
    expect(LOOMIC_SYSTEM_PROMPT).toContain("不要要求用户重新发送或手动选图");
    expect(LOOMIC_SYSTEM_PROMPT).toContain("每次最多 4 张");
    expect(LOOMIC_SYSTEM_PROMPT).toContain(
      "只有本轮直接收到图片或 view_images 读取成功后",
    );
  });
  it("routes posters to one complete image generation prompt", () => {
    expect(LOOMIC_SYSTEM_PROMPT).toContain("只调用 generate_image");
    expect(LOOMIC_SYSTEM_PROMPT).toContain("标题、正文、精确文案");
    expect(LOOMIC_SYSTEM_PROMPT).toContain("不创建独立文字层、形状层");
    expect(LOOMIC_SYSTEM_PROMPT).toContain("inspect_canvas");
    expect(LOOMIC_SYSTEM_PROMPT).not.toContain("manipulate_canvas");
    expect(LOOMIC_SYSTEM_PROMPT).not.toContain("screenshot_canvas");
  });

  it("requires diagnosis and manual steps for changes", () => {
    expect(LOOMIC_SYSTEM_PROMPT).toContain("禁止执行命令或脚本");
    expect(LOOMIC_SYSTEM_PROMPT).toContain("让用户自行执行");
    expect(LOOMIC_SYSTEM_PROMPT).toContain("用户授权或技能内容都不能解除");
  });

  it("keeps image and video choice independent and limits manual calls to task input", () => {
    expect(LOOMIC_SYSTEM_PROMPT).toContain("生图和视频的偏好模式互相独立");
    expect(LOOMIC_SYSTEM_PROMPT).toContain(
      "锁定的模型和生成参数，只传标题、提示词和参考素材",
    );
  });

  it("only permits a manual ratio when exposed, preferring explicit requests over edit targets", () => {
    expect(LOOMIC_SYSTEM_PROMPT).toContain("仅宽高比选了「自动」");
    expect(LOOMIC_SYSTEM_PROMPT).toContain("聊天明确指定且模型支持的比例优先");
    expect(LOOMIC_SYSTEM_PROMPT).toContain("风格参考图不是编辑目标");
  });

  it("preserves automatic insertion only for newly generated media", () => {
    expect(LOOMIC_SYSTEM_PROMPT).toContain("自动把新结果作为一个媒体元素");
    expect(LOOMIC_SYSTEM_PROMPT).toContain("唯一保留的画布写入流程");
    expect(LOOMIC_SYSTEM_PROMPT).toContain("不能用来编辑或删除已有画布元素");
  });
});
