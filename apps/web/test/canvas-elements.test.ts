// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ImageArtifact } from "@loomic/shared";
import { insertImageOnCanvas } from "../src/lib/canvas-elements";
import type {
  ExcalidrawApi,
  ExcalidrawElement,
} from "../src/lib/excalidraw-types";

const artifact: ImageArtifact = {
  type: "image",
  assetId: "asset-1",
  jobId: "job-1",
  url: "https://cdn.example/image.png",
  mimeType: "image/png",
  width: 320,
  height: 240,
};

function createApi() {
  const elements: ExcalidrawElement[] = [];
  const updateScene = vi.fn(
    ({ elements: next }: { elements?: readonly ExcalidrawElement[] }) => {
      if (next) elements.splice(0, elements.length, ...next);
    },
  );
  const api = {
    addFiles: vi.fn(),
    getAppState: () => ({
      scrollX: 0,
      scrollY: 0,
      width: 800,
      height: 600,
      zoom: { value: 1 },
    }),
    getSceneElements: () => elements,
    updateScene,
  };
  return { api: api as unknown as ExcalidrawApi, elements, updateScene };
}

describe("insertImageOnCanvas", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("deduplicates concurrent insertions for one job", async () => {
    let resolveFetch!: (response: Response) => void;
    const responsePromise = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    const fetchMock = vi.fn(() => responsePromise);
    vi.stubGlobal("fetch", fetchMock);
    const { api, updateScene } = createApi();

    const first = insertImageOnCanvas(api, artifact, "token");
    const second = insertImageOnCanvas(api, artifact, "token");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFetch(
      new Response(new Blob(["image"], { type: "image/png" }), {
        status: 200,
      }),
    );
    await Promise.all([first, second]);

    expect(api.addFiles).toHaveBeenCalledTimes(1);
    expect(updateScene).toHaveBeenCalledTimes(1);
    const insertedElement = updateScene.mock.calls
      .flatMap(([scene]) => scene.elements ?? [])
      .find((element) => element.customData?.jobId === "job-1");
    expect(insertedElement?.customData).toMatchObject({ jobId: "job-1" });
  });

  it("does not reinsert a job already present on the canvas", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { api, elements, updateScene } = createApi();
    elements.push({
      id: "image-1",
      type: "image",
      x: 0,
      y: 0,
      width: 320,
      height: 240,
      customData: { jobId: "job-1" },
    });

    await insertImageOnCanvas(api, artifact, "token");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(api.addFiles).not.toHaveBeenCalled();
    expect(updateScene).not.toHaveBeenCalled();
  });
});
