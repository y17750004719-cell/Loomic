import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type SubmitVideoJobFn,
  createVideoGenerateTool,
  runVideoGenerate,
} from "../agent/tools/video-generate.js";
import { loadServerEnv } from "../config/env.js";
import { registerAllProviders } from "../generation/providers/register-all.js";
import {
  clearProviders,
  getAvailableVideoModels,
} from "../generation/providers/registry.js";
import { prepareCanonicalVideoRequest } from "../generation/video-request-service.js";

afterEach(clearProviders);
const native = "seedance-2.5-standard-draft-to-video";
const model = `ZHENZHEN/z-video:${native}`;
function register(enabled = true) {
  registerAllProviders(
    loadServerEnv(
      {
        providerConnections: [
          {
            providerId: "ZHENZHEN",
            connectionId: "z-video",
            protocol: "openai-video",
            baseUrl: "https://api.seedance.nz/v1",
            apiKey: "fake",
            models: [native, "Topaz-Upscale-LowPirce", "MiniMax-H3"],
            capabilities: ["video"],
            enabled,
          },
        ],
      },
      {},
    ),
  );
}
describe("configured add-on models through the host registry", () => {
  it("preserves canvas video operations without exposing them to the Agent", async () => {
    register();
    const models = getAvailableVideoModels();
    expect(models).toHaveLength(3);
    expect(models[0]).not.toHaveProperty("limits");
    expect(models[0]).toHaveProperty("details.rules.operation", "finalize");
    const submit = vi.fn<SubmitVideoJobFn>().mockResolvedValue({
      jobId: "local-job",
      providerMetadata: { taskId: "final-task" },
    });
    const providerOptions = {
      zhenzhen: { metadata: { draft_task_id: "draft" } },
    };
    expect(
      prepareCanonicalVideoRequest({ model, prompt: "", providerOptions })
        .params,
    ).toEqual({ model, prompt: "", providerOptions });
    expect(() =>
      prepareCanonicalVideoRequest({
        model,
        prompt: "",
        providerOptions: { zhenzhen: { metadata: {} } },
      }),
    ).toThrow(/draft_task_id/);
    const result = await runVideoGenerate(
      { model, title: "Final", prompt: "", providerOptions },
      submit,
    );
    expect(result).toMatchObject({
      errorCode: "model_not_found",
      summary: expect.stringContaining(model),
    });
    const tool = createVideoGenerateTool({ submitVideoJob: submit });
    expect(
      tool.schema.safeParse({ model, title: "Final", prompt: "" }).success,
    ).toBe(false);
    expect(
      tool.schema.safeParse({
        model: "ZHENZHEN/z-video:MiniMax-H3",
        title: "Generate",
        prompt: "Animate a city",
      }).success,
    ).toBe(true);
    expect(submit).not.toHaveBeenCalled();
  });
  it("keeps a disabled add-on out of the model registry", () => {
    register(false);
    expect(getAvailableVideoModels()).toEqual([]);
  });
});
