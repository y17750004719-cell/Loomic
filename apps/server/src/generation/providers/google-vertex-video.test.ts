import { expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ create: vi.fn(), query: vi.fn() }));
vi.mock("@google/genai", () => ({
  GenerateVideosOperation: class {},
  GoogleGenAI: class {
    models = { generateVideos: mocks.create };
    operations = { getVideosOperation: mocks.query };
  },
}));
import { GoogleVertexVideoProvider } from "./google-vertex-video.js";

it("resumes the same Vertex operation under the configured project and location", async () => {
  const config = { project: "project", location: "us-central1" };
  const id =
    "projects/project/locations/us-central1/publishers/google/models/veo/operations/op";
  mocks.create.mockResolvedValueOnce({ name: id });
  mocks.query.mockResolvedValueOnce({
    done: true,
    response: { generatedVideos: [{ video: { videoBytes: "YQ==" } }] },
  });
  const submitted = await new GoogleVertexVideoProvider(
    config,
  ).createPrediction({
    model: "google-vertex/veo-3.0-generate-001",
    prompt: "fixture",
  });
  const fresh = new GoogleVertexVideoProvider(config);
  expect(fresh.recoveryKey).toBe("vertex:project:us-central1");
  expect(await fresh.getPrediction(submitted.id)).toMatchObject({
    id,
    status: "succeeded",
    output: "data:video/mp4;base64,YQ==",
  });
  expect(mocks.query).toHaveBeenCalledWith({
    operation: expect.objectContaining({ name: id }),
  });
  expect(mocks.create).toHaveBeenCalledOnce();
});
