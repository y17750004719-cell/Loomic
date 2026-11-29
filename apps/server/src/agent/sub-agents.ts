import type { VideoGenerationPreference } from "@loomic/shared";
import type { SubAgent } from "deepagents";

import type { AvailableVideoModel } from "../generation/providers/registry.js";
import { readonlyToolsMiddleware } from "./readonly-tools.js";
import {
  type SubmitVideoJobFn,
  createVideoGenerateTool,
} from "./tools/video-generate.js";

export function createVideoSubAgent(
  submitVideoJob?: SubmitVideoJobFn,
  preference?: VideoGenerationPreference,
  availableModels?: AvailableVideoModel[],
): SubAgent {
  return {
    name: "video_generate",
    description:
      "Generate a video based on a creative description. Video generation availability depends on provider configuration.",
    systemPrompt: `You are a video generation specialist. Given a description, generate a video using the generate_video tool and return the media result. Do not inspect or edit a canvas, and do not provide placement coordinates.

${
  preference?.mode === "manual"
    ? "The user’s settings lock the model and all generation options. Pass only the title, prompt, and reference media. If a change is needed, ask the user to update 设置偏好 before generating."
    : "Choose a model from the generate_video tool's catalog for this task and its reference media. Pass only parameters the selected model supports, honoring this turn's requirements. Do not invent models or capabilities."
}

If video generation is not available or fails, clearly explain the limitation.`,
    tools: [
      createVideoGenerateTool({
        preference,
        ...(availableModels ? { availableModels } : {}),
        ...(submitVideoJob ? { submitVideoJob } : {}),
      }),
    ],
    middleware: [readonlyToolsMiddleware],
  };
}
