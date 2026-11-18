import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type SubmitVideoJobFn,
  runVideoGenerate,
} from "../agent/tools/video-generate.js";
import { loadServerEnv } from "../config/env.js";
import { registerAllProviders } from "../generation/providers/register-all.js";
import {
  clearProviders,
  getAvailableVideoModels,
} from "../generation/providers/registry.js";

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
  it("exposes new video protocols as opaque details and submits without generic defaults", async () => {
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
    const result = await runVideoGenerate(
      { model, title: "Final", prompt: "", providerOptions },
      submit,
    );
    expect(result.error).toBeUndefined();
    expect(result.providerMetadata).toEqual({ taskId: "final-task" });
    expect(submit).toHaveBeenCalledWith({ model, prompt: "", providerOptions });
    await runVideoGenerate(
      {
        model,
        title: "Invalid",
        prompt: "",
        providerOptions: { zhenzhen: { metadata: {} } },
      },
      submit,
    );
    expect(submit).toHaveBeenCalledOnce();
  });
  it("keeps a disabled add-on out of the model registry", () => {
    register(false);
    expect(getAvailableVideoModels()).toEqual([]);
  });
});
