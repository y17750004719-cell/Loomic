import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { imageEraseBindingFor, imageToolModelBindingFor } from "@loomic/shared";
import Fastify from "fastify";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ZhenzhenImageProvider } from "@loomic/addon-zhenzhen/server/image-adapter";
import { formatImageModelCatalogForAgent } from "../../agent/media-model-catalog-prompt.js";
import { buildApp } from "../../app.js";
import { loadServerEnv } from "../../config/env.js";
import { closeSqlite } from "../../database/sqlite-connection.js";
import { getExecutor } from "../../features/jobs/job-executor.js";
import { createJobService } from "../../features/jobs/job-service.js";
import "../../features/jobs/executors/image-generation.js";
import { emptyWorkflowContent } from "../../features/canvas/workflow-canvas-service.js";
import { registerImageModelRoutes } from "../../http/image-models.js";
import { registerVideoModelRoutes } from "../../http/video-models.js";
import { createLocalClient } from "../../local-client.js";
import { ZHENZHEN_CONNECTIONS } from "../../providers/zhenzhen/zhenzhen-config.js";
import { ZhenzhenVideoProvider } from "../../providers/zhenzhen/zhenzhen-video-adapter.js";
import { createFileQueue } from "../../queue/file-queue.js";
import {
  fromImageJobPayload,
  prepareCanonicalImageRequest,
  toImageJobPayload,
} from "../image-request-service.js";
import { registerAllProviders } from "./register-all.js";
import {
  clearProviders,
  getAvailableImageModels,
  getAvailableVideoModels,
  getImageProvider,
  getVideoProvider,
  resolveVideoProviderName,
} from "./registry.js";

describe("registerAllProviders OpenAI connections", () => {
  afterEach(() => clearProviders());

  it("keeps ZHENZHEN chat, image and supported video models on separate connections", () => {
    registerAllProviders(
      loadServerEnv(
        {
          providerConnections: ZHENZHEN_CONNECTIONS.map((config) => ({
            ...config,
            capabilities: [...config.capabilities],
            apiKey: "shared-key",
            enabled: true,
            models:
              config.connectionId === "z-chat"
                ? ["zhenzhen/gk-4.6"]
                : config.connectionId === "z-image"
                  ? ["zhenzhen-image-g-v2.6-flare"]
                  : ["zhenzhen-video-v31-quality", "minimax-h3"],
          })),
        },
        {},
      ),
    );
    expect(getImageProvider("ZHENZHEN/z-image")).toBeInstanceOf(
      ZhenzhenImageProvider,
    );
    expect(getVideoProvider("ZHENZHEN/z-video")).toBeInstanceOf(
      ZhenzhenVideoProvider,
    );
    expect(getAvailableImageModels().map((model) => model.id)).toEqual([
      "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-flare",
    ]);
    expect(getAvailableVideoModels()).toMatchObject([
      {
        id: "ZHENZHEN/z-video:zhenzhen-video-v31-quality",
        details: { limits: { maxInputImages: 2, allowedDurations: [8] } },
      },
    ]);
    expect(getAvailableVideoModels()).toHaveLength(1);
  });

  it("uses the same declared model capabilities in the directory and repaint submission", async () => {
    const openai = [
      "gpt-image-2.5-flare",
      "gpt-image-2.5-sunburst",
      "gpt-image-2.6-flare",
      "gpt-image-2.6-sunburst",
    ];
    const zhenzhen = [
      "zhenzhen-image-g-v2.6-flare",
      "zhenzhen-image-g-v2.6-sunburst",
    ];
    const connection = {
      enabled: true,
      apiKey: "fixture",
      baseUrl: "https://relay.test/v1",
      capabilities: ["image"] as const,
    };
    const root = await mkdtemp(join(tmpdir(), "loomic-region-capabilities-"));
    const env = loadServerEnv(
      {
        dataRoot: root,
        localStorageRoot: join(root, "storage"),
        providerConnections: [
          {
            ...connection,
            providerId: "change2pro",
            connectionId: "image-openai",
            protocol: "openai-image",
            models: [...openai, "gpt-image-1"],
          },
          {
            ...connection,
            providerId: "change2pro",
            connectionId: "wrong-protocol",
            protocol: "responses",
            models: openai,
          },
          {
            ...connection,
            providerId: "relay",
            connectionId: "other-image",
            protocol: "openai-image",
            models: openai,
          },
          {
            ...connection,
            providerId: "change2pro",
            connectionId: "image-gemini",
            protocol: "gemini",
            models: ["nano-banana-2.1", "gemini-3.1-flash-image-preview"],
          },
          {
            ...connection,
            providerId: "relay",
            connectionId: "gemini",
            protocol: "gemini",
            models: ["nano-banana-2.1"],
          },
          {
            ...connection,
            providerId: "ZHENZHEN",
            connectionId: "z-image",
            protocol: "openai-image",
            models: [...zhenzhen, "zhenzhen-image-g-v2.6-lowprice"],
          },
        ].map((item) => ({ ...item, capabilities: [...item.capabilities] })),
      },
      {},
    );

    const app = buildApp({ env });
    const upstream = vi.fn(() => {
      throw new Error("Unexpected provider request");
    });
    vi.stubGlobal("fetch", upstream);
    try {
      const response = await app.inject("/api/image-models");
      expect(response.statusCode).toBe(200);
      const models = response.json().models as ReturnType<
        typeof getAvailableImageModels
      >;
      expect(
        models.flatMap((model) => imageEraseBindingFor(model) ?? []),
      ).toEqual([
        ...openai.map((modelId) => ({
          connectionId: "change2pro/image-openai",
          modelId,
        })),
        ...openai.map((modelId) => ({
          connectionId: "relay/other-image",
          modelId,
        })),
        { connectionId: "change2pro/image-gemini", modelId: "nano-banana-2.1" },
        { connectionId: "relay/gemini", modelId: "nano-banana-2.1" },
        ...zhenzhen.map((modelId) => ({
          connectionId: "ZHENZHEN/z-image",
          modelId,
        })),
      ]);
      for (const model of models.filter(imageEraseBindingFor)) {
        const fields = model.imageCapabilities?.requestFields;
        if (model.providerId === "ZHENZHEN") {
          expect(model.imageCapabilities?.regionEdit).toBe("mask");
          expect(fields).toEqual(
            expect.arrayContaining(["images", "mask_url", "markup_url"]),
          );
        } else if (model.protocol === "gemini") {
          expect(model.imageCapabilities?.regionEdit).toBe("reference-images");
          expect(fields).toContain("contents");
        } else {
          expect(model.imageCapabilities?.regionEdit).toBe("mask");
          expect(fields).toEqual(expect.arrayContaining(["image[]", "mask"]));
        }
      }
      expect(
        models.find((model) => model.model?.endsWith("lowprice"))
          ?.imageCapabilities?.requestFields,
      ).not.toContain("mask_url");

      const created = await app.inject({
        method: "POST",
        url: "/api/projects",
        payload: { name: "Repaint fixture" },
      });
      expect(created.statusCode, created.body).toBe(201);
      const {
        id: projectId,
        primaryCanvas: { id: canvasId },
      } = created.json().project;
      async function upload(name: string, bytes: Buffer) {
        const form = new FormData();
        form.append("projectId", projectId);
        form.append("canvasId", canvasId);
        form.append(
          "file",
          new Blob([new Uint8Array(bytes)], { type: "image/png" }),
          name,
        );
        const body = new Response(form);
        const contentType = body.headers.get("content-type");
        if (!contentType) throw new Error("Missing multipart content type");
        const result = await app.inject({
          method: "POST",
          url: "/api/uploads",
          headers: { "content-type": contentType },
          payload: Buffer.from(await body.arrayBuffer()),
        });
        expect(result.statusCode, result.body).toBe(201);
        return result.json().asset.id;
      }
      const imageAssetId = await upload(
        "original.png",
        await sharp({
          create: { width: 2, height: 2, channels: 3, background: "blue" },
        })
          .png()
          .toBuffer(),
      );
      const selectionAssetId = await upload(
        "selection.png",
        await sharp(
          Buffer.from([
            255, 0, 255, 255, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0,
          ]),
          { raw: { width: 2, height: 2, channels: 4 } },
        )
          .png()
          .toBuffer(),
      );
      const saved = await app.inject({
        method: "PUT",
        url: `/api/workflow-canvases/${canvasId}`,
        payload: {
          content: {
            ...emptyWorkflowContent,
            nodes: [
              {
                id: "source",
                type: "image-input",
                position: { x: 0, y: 0 },
                data: { label: "Original", assetId: imageAssetId },
              },
            ],
          },
        },
      });
      expect(saved.statusCode, saved.body).toBe(200);
      for (const model of models) {
        const binding = { connectionId: model.provider, modelId: model.model };
        const settings = await app.inject({
          method: "PUT",
          url: "/api/workspace/settings",
          payload: { imageActions: { repaint: { type: "model", ...binding } } },
        });
        expect(settings.statusCode, settings.body).toBe(200);
        const submission = await app.inject({
          method: "POST",
          url: "/api/jobs/image-region-edit",
          payload: {
            canvasId,
            sourceNodeId: "source",
            imageAssetId,
            selectionAssetId,
            binding,
            operation: "repaint",
            requestId: crypto.randomUUID(),
          },
        });
        if (imageEraseBindingFor(model)) {
          expect(submission.statusCode, `${model.id}: ${submission.body}`).toBe(
            201,
          );
          expect(submission.json().job.payload).toMatchObject({
            model: model.id,
            region_edit: { operation: "repaint", binding },
          });
        } else {
          expect(submission.statusCode, `${model.id}: ${submission.body}`).toBe(
            400,
          );
          expect(submission.json().error.message).toContain("不支持该型号");
        }
      }
      const cutoutModel = models.find((model) => model.model === "gpt-image-1");
      const binding =
        cutoutModel && imageToolModelBindingFor(cutoutModel, "cutout");
      if (!cutoutModel || !binding)
        throw new Error("Missing transparent image model fixture");
      const settings = await app.inject({
        method: "PUT",
        url: "/api/workspace/settings",
        payload: { imageActions: { cutout: { type: "model", ...binding } } },
      });
      expect(settings.statusCode, settings.body).toBe(200);
      const cutoutRequest = {
        canvasId,
        sourceNodeId: "source",
        imageAssetId,
        binding,
        operation: "cutout",
        requestId: crypto.randomUUID(),
      };
      const cutout = await app.inject({
        method: "POST",
        url: "/api/jobs/image-region-edit",
        payload: cutoutRequest,
      });
      expect(cutout.statusCode, cutout.body).toBe(201);
      const queued = cutout.json().job;
      expect(queued.payload).toMatchObject({
        model: cutoutModel.id,
        region_edit: cutoutRequest,
      });
      const retry = await app.inject({
        method: "POST",
        url: "/api/jobs/image-region-edit",
        payload: cutoutRequest,
      });
      expect(retry.json().job.id).toBe(queued.id);
      const admin = createLocalClient(env);
      const jobService = createJobService({
        createUserClient: () => admin,
        getAdminClient: () => admin,
      });
      const png = await sharp(Buffer.from([10, 20, 30, 255, 0, 0, 0, 0]), {
        raw: { width: 2, height: 1, channels: 4 },
      })
        .png()
        .toBuffer();
      const provider = getImageProvider(binding.connectionId);
      const validate = vi.spyOn(provider, "validateParams");
      const generate = vi.spyOn(provider, "generate").mockResolvedValue({
        url: `data:image/png;base64,${png.toString("base64")}`,
        mimeType: "image/png",
        width: 2,
        height: 1,
      });
      const run = getExecutor("image_generation");
      if (!run) throw new Error("Missing image generation executor");
      await jobService.markRunning(queued.id);
      const result = await run(queued.id, queued.payload, {
        jobService,
        env,
        queueClient: createFileQueue(root),
        getAdminClient: () => admin,
        queue: "image_generation_jobs",
        msgId: 1,
        renewVt: async () => {},
      });
      expect(validate).not.toHaveBeenCalled();
      expect(generate).toHaveBeenCalledWith(
        expect.objectContaining({
          background: "transparent",
          outputFormat: "png",
          inputImages: [expect.stringMatching(/^data:image\/png;base64,/)],
        }),
      );
      expect(result).toMatchObject({
        mime_type: "image/png",
        width: 2,
        height: 1,
      });
      const updated = (
        await app.inject(`/api/workflow-canvases/${canvasId}`)
      ).json().canvas.content;
      expect(
        updated.nodes.some(
          (node: { data: { label: string } }) => node.data.label === "抠图结果",
        ),
      ).toBe(true);
      expect(upstream).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      await app.close();
      closeSqlite(root);
      await rm(root, { recursive: true, force: true });
    }
  });

  it("exposes saved MiniMax H3 OW models through the video directory with ZHENZHEN routing", async () => {
    const models = ["minimax-h3-ow-i2v-fast", "minimax-h3-ow-t2v"];
    registerAllProviders(
      loadServerEnv(
        {
          providerConnections: [
            {
              providerId: "ZHENZHEN",
              connectionId: "z-video",
              protocol: "openai-video",
              baseUrl: "https://api.seedance.nz/v1",
              capabilities: ["video"],
              apiKey: "video-key",
              models: [...models, "minimax-h3-ow-i2v-fast"],
              enabled: true,
            },
          ],
        },
        {},
      ),
    );
    const app = Fastify();
    try {
      await registerVideoModelRoutes(app);
      const response = await app.inject({
        method: "GET",
        url: "/api/video-models",
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().models).toHaveLength(2);
      expect(response.json().models).toMatchObject(
        models.map((model) => ({
          id: `ZHENZHEN/z-video:${model}`,
          model,
          provider: "ZHENZHEN/z-video",
          providerId: "ZHENZHEN",
          connectionId: "z-video",
          protocol: "openai-video",
          capabilities: {
            textToVideo: true,
            imageToVideo: true,
            videoToVideo: true,
          },
          limits: {
            maxInputImages: 9,
            allowedDurations: [5, 10, 15],
            allowedResolutions: ["480p", "720p", "1080p"],
          },
        })),
      );
      for (const model of models)
        expect(resolveVideoProviderName(`ZHENZHEN/z-video:${model}`)).toBe(
          "ZHENZHEN/z-video",
        );
    } finally {
      await app.close();
    }
  });

  it("routes the existing ZHENZHEN connection to async without changing historical model IDs", () => {
    registerAllProviders(
      loadServerEnv(
        {
          providerConnections: [
            {
              providerId: "ZHENZHEN",
              connectionId: "z-image",
              protocol: "openai-image",
              apiKey: "existing-key",
              baseUrl: "https://api.seedance.nz/v1",
              capabilities: ["image"],
              models: [
                "zhenzhen-image-g-v2.6-sunburst",
                "zhenzhen-image-nb-2.1",
                "gpt-4",
                "sora-2",
              ],
              enabled: true,
            },
            {
              providerId: "ZHENZHEN",
              connectionId: "custom-relay",
              protocol: "openai-image",
              apiKey: "relay-key",
              baseUrl: "https://relay.test/v1",
              capabilities: ["image"],
              models: ["gpt-image-2.6-flare"],
              enabled: true,
            },
          ],
        },
        {},
      ),
    );
    expect(getImageProvider("ZHENZHEN/z-image")).toBeInstanceOf(
      ZhenzhenImageProvider,
    );
    expect(getImageProvider("ZHENZHEN/custom-relay")).not.toBeInstanceOf(
      ZhenzhenImageProvider,
    );
    expect(getAvailableImageModels()).toMatchObject([
      {
        id: "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-sunburst",
        supportsGifAnimation: true,
        connectionId: "z-image",
      },
      { id: "ZHENZHEN/z-image:zhenzhen-image-nb-2.1" },
      { id: "ZHENZHEN/custom-relay:gpt-image-2.6-flare" },
    ]);
    expect(getAvailableImageModels()[1]?.supportsOutputFormat).toBeUndefined();
    expect(getAvailableVideoModels()).toEqual([]);
  });

  it("does not register an image provider from the retired generic OpenAI variables", () => {
    registerAllProviders(
      loadServerEnv(
        {},
        {
          OPENAI_API_KEY: "legacy-key",
          OPENAI_API_BASE: "https://legacy.example/v1",
        },
      ),
    );

    expect(getAvailableImageModels()).toEqual([]);
  });

  it("registers GPT image models only under the configured image connection", () => {
    registerAllProviders(
      loadServerEnv(
        {},
        {
          LOOMIC_PROVIDER_CHANGE2PRO_ENABLED: "true",
          LOOMIC_PROVIDER_CHANGE2PRO_BASE_URL: "https://api.change2pro.com",
          LOOMIC_PROVIDER_CHANGE2PRO_IMAGE_OPENAI_API_KEY: "image-key",
          LOOMIC_PROVIDER_CHANGE2PRO_IMAGE_OPENAI_MODELS: "gpt-image-test",
        },
      ),
    );

    expect(getAvailableImageModels()).toMatchObject([
      {
        id: "change2pro/image-openai:gpt-image-test",
        provider: "change2pro/image-openai",
        connectionId: "image-openai",
      },
    ]);
  });

  it("selects the image implementation from protocol instead of connection ID", () => {
    registerAllProviders(
      loadServerEnv(
        {
          providerConnections: [
            {
              providerId: "openai",
              connectionId: "image-backup",
              protocol: "openai-image",
              apiKey: "image-key",
              baseUrl: "https://api.openai.example/v1",
              capabilities: ["image"],
              models: ["dall-e-test"],
              enabled: true,
            },
          ],
        },
        {},
      ),
    );

    expect(getAvailableImageModels()).toMatchObject([
      {
        id: "openai/image-backup:dall-e-test",
        provider: "openai/image-backup",
      },
    ]);
  });

  it.each([
    ["gemini-nano-banana-2.1", "1k"],
    ["nano-banana-pro", "2k"],
  ] as const)(
    "publishes %s resolution tiers for both protocols and preserves canonical requests",
    async (native, geminiDefault) => {
      const alias = "vendor-nano";
      const connection = {
        providerId: "relay",
        apiKey: "fixture",
        baseUrl: "https://relay.test/v1",
        capabilities: ["image" as const],
        enabled: true,
        modelRules: {
          [alias]: { baseModel: native, category: "image" as const },
        },
      };
      registerAllProviders(
        loadServerEnv(
          {
            providerConnections: [
              {
                ...connection,
                connectionId: "images",
                protocol: "openai-image",
                models: [native, alias, "nano-banana-2"],
              },
              {
                ...connection,
                connectionId: "gemini",
                protocol: "gemini",
                models: [alias],
              },
            ],
          },
          {},
        ),
      );
      const app = Fastify();
      await app.register(registerImageModelRoutes);
      try {
        const response = await app.inject("/api/image-models");
        expect(response.statusCode).toBe(200);
        const { models } = response.json<{
          models: ReturnType<typeof getAvailableImageModels>;
        }>();
        for (const [
          route,
          wireModel,
          protocol,
          defaultResolution,
          sizeField,
        ] of [
          ["images", native, "openai-image", "auto", "image_size"],
          ["images", alias, "openai-image", "auto", "image_size"],
          ["gemini", alias, "gemini", geminiDefault, "imageSize"],
        ] as const) {
          const id = `relay/${route}:${wireModel}`;
          const model = models.find((item) => item.id === id);
          expect(model).toMatchObject({
            model: wireModel,
            protocol,
            ...(wireModel === alias ? { capabilityModel: native } : {}),
            imageCapabilities: {
              resolutions: ["1k", "2k", "4k", "auto"],
              ...(protocol === "openai-image" || geminiDefault === "1k"
                ? { defaultResolution }
                : {}),
              requestFields: expect.arrayContaining([sizeField]),
            },
          });
          for (const resolution of [undefined, "auto", "2k"]) {
            const input = {
              model: id,
              prompt: "A cat",
              ...(resolution ? { resolution } : {}),
            };
            const prepared = prepareCanonicalImageRequest(input);
            expect(prepared.params).toMatchObject({
              model: id,
              resolution: resolution ?? defaultResolution,
            });
            expect(
              fromImageJobPayload(toImageJobPayload(prepared)).params,
            ).toEqual(prepared.params);
          }
        }
        expect(
          models.find(({ id }) => id === "relay/images:nano-banana-2")
            ?.imageCapabilities?.resolutions,
        ).toEqual(["auto"]);
        const catalog = formatImageModelCatalogForAgent(
          getAvailableImageModels(),
        ).split("\n");
        expect(
          catalog.filter((line) => line.includes("resolutions=1k/2k/4k/auto")),
        ).toHaveLength(3);
      } finally {
        await app.close();
      }
    },
  );

  it("marks GPT Image 2.6 GIF support by model ID for official and relay connections", () => {
    registerAllProviders(
      loadServerEnv(
        {
          providerConnections: [
            {
              providerId: "openai",
              connectionId: "official",
              protocol: "openai-image",
              apiKey: "official-key",
              baseUrl: "https://api.openai.com/v1",
              capabilities: ["image"],
              models: [
                "gpt-image-2.6-sunburst",
                "gpt-image-2.6-flare",
                "gpt-image-1.5",
              ],
              enabled: true,
            },
            {
              providerId: "openai",
              connectionId: "relay",
              protocol: "openai-image",
              apiKey: "relay-key",
              baseUrl: "https://relay.example/v1",
              capabilities: ["image"],
              models: ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare"],
              enabled: true,
            },
          ],
        },
        {},
      ),
    );

    const models = getAvailableImageModels();
    for (const model of models) {
      expect(model.supportsOutputFormat).toBe(true);
      expect(model.optionsProvider).toBe("openai");
    }
    expect(
      models.find(
        (model) => model.id === "openai/official:gpt-image-2.6-sunburst",
      )?.supportsGifAnimation,
    ).toBe(true);
    expect(
      models.find((model) => model.id === "openai/official:gpt-image-1.5")
        ?.supportsGifAnimation,
    ).toBeUndefined();
    expect(
      models.find((model) => model.id === "openai/relay:gpt-image-2.6-sunburst")
        ?.supportsGifAnimation,
    ).toBe(true);
    expect(
      models.find((model) => model.id === "openai/relay:gpt-image-2.6-flare")
        ?.supportsGifAnimation,
    ).toBe(true);
  });

  it.each(["responses", "chat-completions", "openai-image", "gemini"] as const)(
    "recognizes image 2.6 aliases only through OpenAI adapters using %s",
    (protocol) => {
      registerAllProviders(
        loadServerEnv(
          {
            providerConnections: [
              {
                providerId: "relay",
                connectionId: "image",
                protocol,
                apiKey: "key",
                baseUrl: "https://relay.example/v1",
                capabilities: ["image"],
                enabled: true,
                models: ["zhenzhen-image-g-v2.6-lowprice"],
              },
            ],
          },
          {},
        ),
      );
      expect(getAvailableImageModels()).toMatchObject([
        {
          id: "relay/image:zhenzhen-image-g-v2.6-lowprice",
          model: "zhenzhen-image-g-v2.6-lowprice",
        },
      ]);
      const model = getAvailableImageModels()[0];
      expect(model?.supportsGifAnimation).toBe(
        protocol === "gemini" ? undefined : true,
      );
      expect(model?.supportsOutputFormat).toBe(
        protocol === "gemini" ? undefined : true,
      );
      expect(model?.optionsProvider).toBe(
        protocol === "gemini" ? "gemini" : "openai",
      );
    },
  );

  it.each(["responses", "chat-completions", "openai-image", "gemini"] as const)(
    "advertises standard formats only for GPT Image models using %s",
    (protocol) => {
      registerAllProviders(
        loadServerEnv(
          {
            providerConnections: [
              {
                providerId: "relay",
                connectionId: "image",
                protocol,
                apiKey: "key",
                baseUrl: "https://relay.example/v1",
                capabilities: ["image"],
                enabled: true,
                models: [
                  "gpt-image-1",
                  "gpt-image-1-mini",
                  "gpt-image-1.5",
                  "gpt-image-2",
                  "gpt-image-2.5",
                  "dall-e-3",
                  "gemini-2.5-flash-image",
                ],
              },
            ],
          },
          {},
        ),
      );
      for (const model of getAvailableImageModels()) {
        expect(model.supportsOutputFormat).toBe(
          protocol !== "gemini" && model.model?.startsWith("gpt-image-")
            ? true
            : undefined,
        );
        expect(model.supportsGifAnimation).toBeUndefined();
        expect(model.optionsProvider).toBe(
          protocol !== "gemini" &&
            (model.model?.startsWith("gpt-image-") ||
              (model.model?.includes("gemini") &&
                model.model.includes("image")))
            ? "openai"
            : protocol === "gemini"
              ? "gemini"
              : undefined,
        );
        if (model.model === "gemini-2.5-flash-image" && protocol !== "gemini")
          expect(model.imageCapabilities?.requestFields).toEqual([
            "aspect_ratio",
            "quality",
          ]);
      }
    },
  );

  it.each(["responses", "chat-completions", "openai-image", "gemini"] as const)(
    "registers only unique image models from a mixed %s connection",
    (protocol) => {
      registerAllProviders(
        loadServerEnv(
          {
            providerConnections: [
              {
                providerId: "mixed",
                connectionId: "all",
                protocol,
                apiKey: "key",
                baseUrl: "https://api.example.test/v1",
                capabilities: ["chat"],
                models: ["gpt-4", "dall-e-3", "dall-e-3", "sora-2"],
                enabled: true,
              },
            ],
          },
          {},
        ),
      );
      expect(getAvailableImageModels().map((model) => model.id)).toEqual([
        "mixed/all:dall-e-3",
      ]);
    },
  );

  it("does not register media for disabled, keyless or chat-only model lists", () => {
    const base = {
      providerId: "mixed",
      connectionId: "all",
      protocol: "responses" as const,
      apiKey: "key",
      baseUrl: "https://api.example.test/v1",
      capabilities: ["image" as const],
      models: ["dall-e-3"],
      enabled: true,
    };
    registerAllProviders(
      loadServerEnv(
        {
          providerConnections: [
            { ...base, enabled: false },
            { ...base, apiKey: "" },
            { ...base, models: ["gpt-4"] },
          ],
        },
        {},
      ),
    );
    expect(getAvailableImageModels()).toEqual([]);
    expect(getAvailableVideoModels()).toEqual([]);
  });

  it.each(["responses", "chat-completions", "openai-image", "gemini"] as const)(
    "registers classified video models on %s without changing legacy providers",
    (protocol) => {
      const model = protocol === "gemini" ? "veo-2.0-generate-001" : "sora-2";
      registerAllProviders(
        loadServerEnv(
          {
            metasoApiKey: "legacy-key",
            providerConnections: [
              {
                providerId: "mixed",
                connectionId: "all",
                protocol,
                apiKey: "key",
                baseUrl: "https://api.example.test",
                capabilities: ["chat"],
                models: ["gpt-4", "dall-e-3", model, model],
                enabled: true,
              },
            ],
          },
          {},
        ),
      );
      expect(getAvailableVideoModels().map((item) => item.id)).toEqual([
        "metaso/minimax-h3",
        `mixed/all:${model}`,
      ]);
      expect(
        getAvailableVideoModels().find(
          (item) => item.id === `mixed/all:${model}`,
        ),
      ).toMatchObject({
        providerId: "mixed",
        connectionId: "all",
        protocol,
      });
      expect(resolveVideoProviderName(`mixed/all:${model}`)).toBe("mixed/all");
      expect(getAvailableImageModels().map((item) => item.id)).toEqual([
        "mixed/all:dall-e-3",
      ]);
    },
  );
});
