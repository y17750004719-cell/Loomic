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

  it("executes the final skill prompt and follows the skill format", () => {
    expect(LOOMIC_SYSTEM_PROMPT).toContain(
      "将技能产出的最终提示词直接传入 generate_image 的 prompt",
    );
    expect(LOOMIC_SYSTEM_PROMPT).toContain(
      "仅当用户明确要求「只要提示词」或「先不生成」时才只输出文本",
    );
    expect(LOOMIC_SYSTEM_PROMPT).toContain(
      "提示词组织范式（如全局重绘）以技能规范为准",
    );
  });

  it("retries from original references and limits edits of generated images", () => {
    expect(LOOMIC_SYSTEM_PROMPT).toContain("默认回到最初的原始参考图集合重跑");
    expect(LOOMIC_SYSTEM_PROMPT).toContain(
      "通过 list_images 和 view_images 找回并确认原始参考图的 imageRef，完整传入 inputImages",
    );
    expect(LOOMIC_SYSTEM_PROMPT).toContain(
      "仅当成图大局已满意且只需修极小单点瑕疵，或用户明确要求「就在刚生成的这张图上改」时，才将对应生成图作为 inputImages",
    );
  });

  it("reuses the full submitted prompt and changes only requested parts", () => {
    expect(LOOMIC_SYSTEM_PROMPT).toContain(
      "以最近一次有效提交（或用户指定版本）的完整 prompt 为底稿，只对用户要求的内容做局部修改",
    );
    expect(LOOMIC_SYSTEM_PROMPT).toContain(
      "严禁整篇重写或私自删改用户未要求调整的段落",
    );
  });

  it("prefers the main reference aspect ratio in automatic mode", () => {
    expect(LOOMIC_SYSTEM_PROMPT).toContain("自动模式下，任务需要明确构图时");
    expect(LOOMIC_SYSTEM_PROMPT).toContain(
      "用户未明确指定画幅或像素尺寸时，若有主构图或主编辑目标参考图，优先沿用该主参考图的原始宽高比（模型支持时）",
    );
  });

  it("preserves automatic insertion only for newly generated media", () => {
    expect(LOOMIC_SYSTEM_PROMPT).toContain("自动把新结果作为一个媒体元素");
    expect(LOOMIC_SYSTEM_PROMPT).toContain("唯一保留的画布写入流程");
    expect(LOOMIC_SYSTEM_PROMPT).toContain("不能用来编辑或删除已有画布元素");
  });
  it("honors authoritative task state, pending status and critic results without a retry", () => {
    expect(LOOMIC_SYSTEM_PROMPT).toContain("<active_creative_task>");
    expect(LOOMIC_SYSTEM_PROMPT).toContain(
      '<latest_visual_critic status="completed">',
    );
    expect(LOOMIC_SYSTEM_PROMPT).toContain(
      "Do not repeat the review with view_images or automatically call generate_image",
    );
    expect(LOOMIC_SYSTEM_PROMPT).toContain("<pending_generation_guard>");
    expect(LOOMIC_SYSTEM_PROMPT).toContain(
      "Do not review older images or describe any pending image",
    );
  });
});
