// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { mjParamsSchema } from "@loomic/shared";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  applyMidjourneyVersionPatch,
  countActiveMidjourneyAdvancedParams,
} from "../src/components/workflow/midjourney/midjourney-param-helpers";
import { workflowCanvasFixture } from "./helpers/workflow-canvas-state";
import { getApi, getFlow, show } from "./workflow-canvas.fixtures";

const flow = getFlow();
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const selectNode = (id: string) =>
  act(() =>
    flow.props.onNodesChange?.([{ id, type: "select", selected: true }]),
  );
const imageCanvas = (data: Record<string, unknown> = {}) =>
  workflowCanvasFixture(
    {},
    {
      nodes: [
        {
          id: "image",
          type: "image-generator",
          position: { x: -260, y: 80 },
          width: 320,
          height: 220,
          data: { label: "图片", prompt: "a quiet garden", ...data },
        },
      ],
      edges: [],
    },
  );
const connection = {
  connectionId: "mj-a",
  displayName: "MJ Alpha",
  defaultSpeedMode: "fast" as const,
};

const savedDownloadId = "00000000-0000-4000-8000-000000000336";
const recoveryData = {
  model: "midjourney:v7",
  mjParams: { connectionId: connection.connectionId },
};
const liveImage = () =>
  flow.props.nodes?.find((node) => node.id === "image")?.data;
const downloadLabel = "重新下载图片（不扣费）";
const abandonLabel = "放弃旧图并重新生成";

it("renders the downloading title and overlay", () => {
  show(
    imageCanvas({ ...recoveryData, status: "running", mjProgress: "下载中" }),
  );
  expect(screen.getByText("Midjourney · 下载中")).toBeInTheDocument();
  expect(screen.getByText("正在下载成图")).toBeInTheDocument();
});

it("reuses the saved job and calls only the free download endpoint", async () => {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => ({
    ok: true,
    json: async () => ({ job: { id: savedDownloadId, status: "running" } }),
  }));
  vi.stubGlobal("fetch", fetch);
  show(
    imageCanvas({
      ...recoveryData,
      status: "failed",
      recoverableDownloadJobId: savedDownloadId,
    }),
  );
  expect(screen.queryByRole("button", { name: "重试" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: downloadLabel }));
  await waitFor(() =>
    expect(liveImage()).toMatchObject({
      jobId: savedDownloadId,
      mjProgress: "下载中",
      recoverableDownloadJobId: undefined,
    }),
  );
  expect(
    fetch.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toEqual([
    [
      expect.stringContaining(
        `/api/midjourney/jobs/${savedDownloadId}/retry-download`,
      ),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ canvasId: "canvas-1", nodeId: "image" }),
      }),
    ],
  ]);
});

it.each([true, false])(
  "confirms abandonment, preserves cancellation, and restores the prior download after failure (save fails: %s)",
  async (saveFails) => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? Response.json({ message: "isolated 503" }, { status: 503 })
        : Response.json({ definitions: [] }),
    );
    vi.stubGlobal("fetch", fetch);
    const submissions = () =>
      fetch.mock.calls.filter(([, init]) => init?.method === "POST");
    const nativeConfirm = vi.fn();
    vi.stubGlobal("confirm", nativeConfirm);
    show(
      imageCanvas({
        ...recoveryData,
        status: "failed",
        recoverableDownloadJobId: savedDownloadId,
      }),
      [],
      { midjourneyConnections: [connection] },
    );
    const open = async () => {
      fireEvent.click(screen.getByRole("button", { name: abandonLabel }));
      return screen.findByRole("dialog", { name: "已有已生成的图片" });
    };
    fireEvent.click(within(await open()).getByRole("button", { name: "取消" }));
    await act(async () => {});
    expect(liveImage()?.recoverableDownloadJobId).toBe(savedDownloadId);
    expect(submissions()).toHaveLength(0);
    if (saveFails)
      getApi().saveWorkflowCanvas.mockRejectedValueOnce(
        new Error("persist failed"),
      );
    fireEvent.click(
      within(await open()).getByRole("button", { name: abandonLabel }),
    );
    await waitFor(() => {
      expect(
        screen
          .getAllByRole("alert")
          .some((item) =>
            item.textContent?.includes(
              saveFails ? "保存画布状态失败" : "isolated 503",
            ),
          ),
      ).toBe(true);
      expect(liveImage()?.recoverableDownloadJobId).toBe(savedDownloadId);
    });
    expect(nativeConfirm).not.toHaveBeenCalled();
    if (saveFails) expect(submissions()).toHaveLength(0);
    else {
      expect(submissions()).toHaveLength(1);
      expect(submissions()[0]?.[0]).toContain("/api/midjourney/jobs/imagine");
      expect(JSON.parse(String(submissions()[0]?.[1]?.body)).mjRunKey).not.toBe(
        savedDownloadId,
      );
    }
  },
);

it("hides the virtual group when no enabled Midjourney connections exist", async () => {
  show(imageCanvas());
  selectNode("image");
  fireEvent.click(screen.getByRole("button", { name: "选择图像模型" }));
  expect(
    screen.queryByText("Midjourney", { selector: "div" }),
  ).not.toBeInTheDocument();
  expect(
    document.querySelector("[data-generator-composer]"),
  ).toBeInTheDocument();
});

it("switches into MJ without losing prompt, edges or ordinary settings and renders the flat editor", async () => {
  const detail = imageCanvas({
    imageSettingsByModel: {
      ordinary: { resolution: "2k", aspectRatio: "4:3" },
    },
  });
  detail.content.edges = [
    {
      id: "image-edge",
      source: "image-input",
      sourceHandle: "image",
      target: "image",
      targetHandle: "image",
    },
    {
      id: "text-edge",
      source: "text",
      sourceHandle: "text",
      target: "image",
      targetHandle: "text",
    },
  ];
  show(detail, [], {
    imageModels: [
      {
        id: "ordinary",
        model: "ordinary",
        providerId: "fixture",
        connectionId: "fixture",
        provider: "fixture",
        displayName: "Ordinary",
        description: "fixture",
        imageCapabilities: {
          supportsEditMask: false,
          backgrounds: ["opaque"],
          outputFormats: ["png"],
          qualities: [],
          resolutions: ["2k"],
          inputModes: ["text-to-image", "image-to-image"],
          maxInputImages: 14,
          maxOutputs: 1,
        },
      },
    ],
    midjourneyConnections: [connection],
  });
  selectNode("image");
  expect(screen.getByDisplayValue("a quiet garden")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "选择图像模型" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Midjourney V7.0" }),
  );
  const composer = document.querySelector("[data-mj-composer]") as HTMLElement;
  expect(composer).toBeInTheDocument();
  expect(composer.style.transform).toBe("translateX(-50%)");
  expect(composer.style.maxHeight).toBe("");
  expect(composer.parentElement).toHaveClass("overflow-hidden");
  expect(composer.parentElement).toHaveClass("z-[25]");
  expect(
    flow.props.nodes?.find((node) => node.id === "image")?.data,
  ).toMatchObject({
    model: "midjourney:v7",
    prompt: "a quiet garden",
    imageSettingsByModel: {
      ordinary: { resolution: "2k", aspectRatio: "4:3" },
    },
  });
  expect(flow.props.edges).toHaveLength(2);
  expect(flow.props.edges).toContainEqual(
    expect.objectContaining({
      id: "text-edge",
      sourceHandle: "text",
      targetHandle: "image",
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "选择图像模型" }));
  fireEvent.click(await screen.findByRole("button", { name: "Ordinary" }));
  expect(
    flow.props.nodes?.find((node) => node.id === "image")?.data,
  ).toMatchObject({
    model: "ordinary",
    prompt: "a quiet garden",
    mjParams: { version: "v7", connectionId: "mj-a" },
    resolution: "2k",
    aspectRatio: "4:3",
  });
  fireEvent.click(screen.getByRole("button", { name: "选择图像模型" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Midjourney V7.0" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "高级设置" }));
  expect(screen.getByText("风格化程度")).toBeInTheDocument();
  expect(screen.getByText("多样性")).toBeInTheDocument();
  expect(screen.getByText("怪异度")).toBeInTheDocument();
  expect(screen.getByText("更多高级参数 ▾")).toBeInTheDocument();
  expect(
    document.querySelectorAll(
      "select, input[type=range], input[type=checkbox]",
    ),
  ).toHaveLength(0);
  expect(screen.getByText("100", { selector: "output" })).toHaveAttribute(
    "translate",
    "no",
  );
  expect(
    document.querySelector("[data-mj-advanced] [role=tablist]"),
  ).toBeNull();
  expect(document.body.textContent).not.toContain("AutoLink");
  expect(document.body.textContent).not.toContain("中译英");
});

it("uses the hard MJ image-edge ceiling without mutating connected edges", async () => {
  const edges = Array.from({ length: 6 }, (_, index) => ({
    id: `image-${index}`,
    source: `input-${index}`,
    sourceHandle: "image",
    target: "image",
    targetHandle: "image",
  }));
  const nodes = [
    ...Array.from({ length: 6 }, (_, index) => ({
      id: `input-${index}`,
      type: "image-input",
      position: { x: 0, y: index * 260 },
      width: 220,
      height: 220,
      data: {
        label: `input ${index}`,
        assetId: `asset-${index}`,
        mimeType: "image/png",
      },
    })),
    {
      id: "image",
      type: "image-generator",
      position: { x: 500, y: 0 },
      width: 320,
      height: 220,
      data: { label: "image", prompt: "too many refs" },
    },
  ];
  show(workflowCanvasFixture({}, { nodes, edges }), [], {
    midjourneyConnections: [connection],
  });
  selectNode("image");
  fireEvent.click(screen.getByRole("button", { name: "选择图像模型" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Midjourney V7.0" }),
  );
  expect(screen.getByText(/当前已连接 6 张/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "生成图片" })).toBeDisabled();
  expect(flow.props.edges).toHaveLength(6);
  expect(
    mjParamsSchema.parse({ version: "v6.1", stylize: 250, seed: 42 }).seed,
  ).toBe(42);
});

it("does not add a second MJ editor while a new run is pending", () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(() => new Promise(() => {})),
  );
  show(
    workflowCanvasFixture(
      {},
      {
        nodes: [
          {
            id: "mj",
            type: "image-generator",
            position: { x: 100, y: 80 },
            width: 320,
            height: 220,
            data: {
              label: "MJ",
              status: "running",
              model: "midjourney:v7",
              mjParams: mjParamsSchema.parse({
                connectionId: connection.connectionId,
              }),
              mjResult: {
                taskId: "previous",
                connectionId: connection.connectionId,
                speedMode: "default",
                action: "IMAGINE",
                resultKind: "grid",
                finalPrompt: "old",
                buttons: [{ customId: "U1", label: "U1", emoji: "" }],
              },
              originJobId: "previous",
            },
          },
        ],
        edges: [],
      },
    ),
    [],
    { midjourneyConnections: [connection] },
  );
  selectNode("mj");
  expect(document.querySelector("[data-mj-action-bar]")).toBeNull();
  expect(document.querySelector("[data-mj-composer]")).toBeInTheDocument();
});

it("keeps advanced values dormant across version changes and counts no defaults", () => {
  const params = mjParamsSchema.parse({
    version: "v7",
    stylize: 100,
    chaos: 0,
    weird: 0,
    iw: 1,
    sw: 0,
    seed: 55,
    exp: 30,
    consistencyRefs: [{ kind: "asset", value: "asset-1" }],
  });
  expect(countActiveMidjourneyAdvancedParams(params)).toBe(3);
  const legacy = applyMidjourneyVersionPatch(params, "v5.2");
  expect(legacy).toMatchObject({
    version: "v5.2",
    seed: 55,
    exp: 30,
    consistencyRefs: [{ value: "asset-1" }],
  });
});

it("shows the model-footer connection switch when multiple MJ connections are enabled", () => {
  const second = {
    connectionId: "mj-b",
    displayName: "MJ Beta",
    defaultSpeedMode: "relax" as const,
  };
  show(
    imageCanvas({
      model: "midjourney:v7",
      mjParams: {
        ...mjParamsSchema.parse({}),
        connectionId: connection.connectionId,
      },
    }),
    [],
    { midjourneyConnections: [connection, second] },
  );
  selectNode("image");
  fireEvent.click(screen.getByRole("button", { name: "选择图像模型" }));
  expect(screen.getByText("Midjourney 连接")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "MJ Beta" })).toBeInTheDocument();
});

it("uses one shared input before and after switching to Midjourney V8", async () => {
  const detail = imageCanvas();
  detail.content.nodes.push({
    id: "text",
    type: "text",
    position: { x: 0, y: 0 },
    data: { label: "Text", text: "A garden" },
  });
  show(detail, [], { midjourneyConnections: [connection] });
  selectNode("image");
  const target = screen.getByRole("region", { name: "image" });
  const inputs = () =>
    [...target.querySelectorAll('[data-handlepos="left"]')].map((port) =>
      port.getAttribute("data-handleid"),
    );
  expect(inputs()).toEqual(["image"]);
  act(() =>
    flow.props.onConnect?.({
      source: "text",
      sourceHandle: "text",
      target: "image",
      targetHandle: "image",
    }),
  );
  expect(flow.props.edges).toEqual([
    expect.objectContaining({ sourceHandle: "text", targetHandle: "image" }),
  ]);
  fireEvent.click(screen.getByRole("button", { name: "选择图像模型" }));
  fireEvent.click(await screen.findByRole("button", { name: "Midjourney V8" }));
  expect(inputs()).toEqual(["image"]);
  const composer = document.querySelector("[data-mj-composer]");
  expect(composer).toHaveClass(
    "w-[450px]",
    "rounded-xl",
    "p-2",
    "overflow-visible",
  );
  const settings = screen.getByRole("button", { name: "Midjourney 图像设置" });
  expect(settings).toHaveTextContent("1:1 · 默认");
  expect(settings.parentElement?.firstElementChild).toBe(settings);
  expect(
    [
      ...(settings.parentElement?.lastElementChild?.querySelectorAll(
        "button",
      ) ?? []),
    ].map((b) => b.getAttribute("aria-label")),
  ).toEqual(["选择图像模型", "高级设置", "生成图片"]);
  fireEvent.click(settings);
  expect(await screen.findByRole("dialog", { name: "图片设置" })).toHaveClass(
    "pointer-events-auto",
  );
  const speed = screen.getByRole("group", { name: "MJ 速度" });
  const quality = screen.getByRole("group", { name: "MJ 画质" });
  for (const [group, count] of [
    [speed, 4],
    [quality, 5],
  ] as const) {
    expect(within(group).getAllByRole("button")).toHaveLength(count);
    expect(
      group.querySelector('[data-slot="selection-plate"]'),
    ).toBeInTheDocument();
  }
  fireEvent.click(screen.getByRole("button", { name: "16:9" }));
  fireEvent.click(within(speed).getByRole("button", { name: "Fast" }));
  fireEvent.click(within(quality).getByRole("button", { name: "2" }));
  expect(settings).toHaveTextContent("16:9 · Fast · 2x");
});

it("lets a saved node explicitly replace its unavailable connection with the only active one", async () => {
  show(
    imageCanvas({
      model: "midjourney:v7",
      mjParams: { version: "v7", connectionId: "retired", aspectRatio: "4:3" },
    }),
    [],
    { midjourneyConnections: [connection] },
  );
  selectNode("image");
  const data = () =>
    flow.props.nodes?.find((node) => node.id === "image")?.data;
  expect(data()?.mjParams).toMatchObject({
    connectionId: "retired",
    aspectRatio: "4:3",
  });
  fireEvent.click(screen.getByRole("button", { name: "选择图像模型" }));
  fireEvent.click(await screen.findByRole("button", { name: "MJ Alpha" }));
  expect(data()?.mjParams).toMatchObject({
    connectionId: "mj-a",
    aspectRatio: "4:3",
  });
});

it("renders the selected historical MJ actions and Seed alongside an ordinary output", () => {
  const output = (id: string) => ({
    id,
    jobId: id,
    assetId: id,
    mimeType: "image/png",
    width: 24,
    height: 24,
    createdAt: "2026-01-01T00:00:00Z",
  });
  show(
    imageCanvas({
      status: "succeeded",
      originJobId: "ordinary",
      currentOutputId: "ordinary",
      outputs: [
        {
          ...output("older"),
          mjResult: {
            taskId: "historical",
            connectionId: connection.connectionId,
            speedMode: "fast",
            action: "IMAGINE",
            resultKind: "grid",
            finalPrompt: "historical",
            buttons: [{ customId: "U1", label: "U1", emoji: "" }],
            seed: 12345,
          },
        },
        output("ordinary"),
      ],
    }),
    [],
    { midjourneyConnections: [connection] },
  );
  selectNode("image");
  expect(screen.queryByRole("button", { name: "U1" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "选择第 1 个生成结果" }));
  expect(screen.getByRole("button", { name: "U1" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "复制 Seed" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "选择第 2 个生成结果" }));
  expect(screen.queryByRole("button", { name: "U1" })).toBeNull();
});

it.each([true, false])(
  "submits normalized MJ prompt only when the connected image is ready (%s)",
  async (ready) => {
    const submit = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ message: "mock stopped after submission" }),
    });
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) =>
      url.includes("/api/midjourney/jobs/imagine")
        ? submit(init.body)
        : { ok: true, blob: async () => new Blob() },
    );
    const detail = imageCanvas({
      model: "midjourney:v7",
      prompt: "quiet\ngarden",
      mjParams: { connectionId: connection.connectionId },
    });
    detail.content.nodes.push({
      id: "reference",
      type: "image-input",
      position: { x: 0, y: 0 },
      data: {
        label: "Reference",
        ...(ready ? { assetId: "fixture-ref", mimeType: "image/png" } : {}),
      },
    });
    detail.content.edges.push({
      id: "reference-edge",
      source: "reference",
      target: "image",
      sourceHandle: "image",
      targetHandle: "image",
    });
    show(detail, [], { midjourneyConnections: [connection] });
    selectNode("image");
    fireEvent.click(screen.getByRole("button", { name: "生成图片" }));
    await waitFor(() =>
      expect(
        flow.props.nodes?.find((node) => node.id === "image")?.data.status,
      ).toBe("failed"),
    );
    if (ready) {
      expect(submit).toHaveBeenCalledOnce();
      expect(JSON.parse(submit.mock.calls[0]?.[0])).toMatchObject({
        prompt: "quiet garden",
        params: { imageRefs: ["fixture-ref"] },
      });
    } else {
      expect(submit).not.toHaveBeenCalled();
    }
  },
);
