import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

const generateImage = vi.hoisted(() => vi.fn());
const downloadImageBuffer = vi.hoisted(() => vi.fn());
const getDefaultImageModelId = vi.hoisted(() => vi.fn(() => "image-model"));
const resolveImageProviderName = vi.hoisted(() => vi.fn(() => "test-provider"));

vi.mock("../generation/image-generation.js", () => ({ generateImage }));
vi.mock("../generation/utils.js", () => ({ downloadImageBuffer }));
vi.mock("../generation/providers/registry.js", () => ({
  getDefaultImageModelId,
  resolveImageProviderName,
}));

import { CreditServiceError } from "../features/credits/credit-service.js";
import { TierGuardError } from "../features/credits/tier-guard.js";
import { registerGenerateRoutes } from "./generate.js";

const user = {
  accessToken: "token",
  email: "maker@example.com",
  id: "user-1",
  userMetadata: {},
};
const viewer = {
  membership: { role: "owner", userId: "user-1", workspaceId: "workspace-1" },
  profile: {
    id: "user-1",
    email: user.email,
    displayName: "Maker",
    avatarUrl: null,
  },
  workspace: {
    id: "workspace-1",
    name: "Maker",
    ownerUserId: "user-1",
    type: "personal",
  },
};
const apps: Array<ReturnType<typeof Fastify>> = [];

afterEach(async () => {
  vi.clearAllMocks();
  for (const app of apps.splice(0)) await app.close();
});

function services(overrides: Record<string, unknown> = {}) {
  const auth = { authenticate: vi.fn(async () => user) };
  const viewerService = { ensureViewer: vi.fn(async () => viewer) };
  const uploadService = {
    uploadFile: vi.fn(async () => ({
      url: "https://signed.example/image.png",
      asset: { id: "asset-1" },
    })),
  };
  const creditService = {
    getSubscription: vi.fn(async () => ({ plan: "free" })),
    deductCredits: vi.fn(async () => "tx-1"),
  };
  const tierGuard = {
    checkModelAccess: vi.fn(),
    checkResolution: vi.fn(),
    checkVideoResolution: vi.fn(),
    checkConcurrency: vi.fn(async () => undefined),
    calculateCreditCost: vi.fn(() => 0),
  };
  return {
    auth,
    viewerService,
    uploadService,
    creditService,
    tierGuard,
    ...overrides,
  };
}

async function createApp(options: Record<string, unknown> = {}) {
  const app = Fastify();
  apps.push(app);
  await registerGenerateRoutes(app, services(options) as never);
  return app;
}

describe("generation routes", () => {
  it("rejects missing auth and invalid image payloads", async () => {
    const options = services({
      auth: { authenticate: vi.fn(async () => null) },
    });
    const app = await createApp(options);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/agent/generate-image",
          payload: {},
        })
      ).statusCode,
    ).toBe(401);

    options.auth.authenticate.mockResolvedValue(user);
    const invalid = await app.inject({
      method: "POST",
      url: "/api/agent/generate-image",
      payload: { prompt: "" },
    });
    expect(invalid.statusCode).toBe(400);
  });

  it("generates and uploads an image", async () => {
    generateImage.mockResolvedValue({
      url: "https://source.example/image.png",
      mimeType: "image/png",
      width: 512,
      height: 512,
    });
    downloadImageBuffer.mockResolvedValue(Buffer.from("image"));
    const options = services();
    const app = await createApp(options);
    const response = await app.inject({
      method: "POST",
      url: "/api/agent/generate-image",
      payload: { prompt: "sunrise", model: "image-model", quality: "hd" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      assetId: "asset-1",
      mimeType: "image/png",
    });
    expect(options.uploadService.uploadFile).toHaveBeenCalled();
  });

  it("maps tier, credit, provider, and upstream image failures", async () => {
    const tier = services({
      tierGuard: {
        ...services().tierGuard,
        checkModelAccess: vi.fn(() => {
          throw new TierGuardError("model_not_accessible", "upgrade", 403);
        }),
      },
    });
    const app = await createApp(tier);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/agent/generate-image",
          payload: { prompt: "x" },
        })
      ).statusCode,
    ).toBe(403);

    const credit = services({
      creditService: {
        ...services().creditService,
        deductCredits: vi.fn(async () => {
          throw new CreditServiceError(
            "insufficient_credits",
            "no credits",
            402,
          );
        }),
      },
      tierGuard: {
        ...services().tierGuard,
        calculateCreditCost: vi.fn(() => 1),
      },
    });
    const creditApp = await createApp(credit);
    expect(
      (
        await creditApp.inject({
          method: "POST",
          url: "/api/agent/generate-image",
          payload: { prompt: "x" },
        })
      ).statusCode,
    ).toBe(402);

    generateImage.mockRejectedValueOnce(new Error("No provider registered"));
    const providerApp = await createApp();
    expect(
      (
        await providerApp.inject({
          method: "POST",
          url: "/api/agent/generate-image",
          payload: { prompt: "x" },
        })
      ).statusCode,
    ).toBe(400);

    generateImage.mockRejectedValueOnce(new Error("upstream unavailable"));
    const failed = await providerApp.inject({
      method: "POST",
      url: "/api/agent/generate-image",
      payload: { prompt: "x" },
    });
    expect(failed.statusCode).toBe(502);
  });

  it("handles video route validation and unavailable services", async () => {
    const unauthenticated = services({
      auth: { authenticate: vi.fn(async () => null) },
    });
    const app = await createApp(unauthenticated);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/agent/generate-video",
          payload: {},
        })
      ).statusCode,
    ).toBe(401);

    const noJobApp = await createApp();
    expect(
      (
        await noJobApp.inject({
          method: "POST",
          url: "/api/agent/generate-video",
          payload: { prompt: "x" },
        })
      ).statusCode,
    ).toBe(503);
  });
});
