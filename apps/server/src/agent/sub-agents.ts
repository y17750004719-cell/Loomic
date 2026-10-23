import type { SubAgent } from "deepagents";

import { readonlyToolsMiddleware } from "./readonly-tools.js";
import {
  type SubmitVideoJobFn,
  createVideoGenerateTool,
} from "./tools/video-generate.js";

export function createVideoSubAgent(
  submitVideoJob?: SubmitVideoJobFn,
): SubAgent {
  return {
    name: "video_generate",
    description:
      "Generate a video based on a creative description. Video generation availability depends on provider configuration.",
    systemPrompt: `You are a video generation specialist. Given a description, generate a video using the generate_video tool and return the media result. Do not inspect or edit a canvas, and do not provide placement coordinates.

If video generation is not available or fails, clearly explain the limitation.`,
    tools: [createVideoGenerateTool(submitVideoJob ? { submitVideoJob } : {})],
    middleware: [readonlyToolsMiddleware],
  };
}
