import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadServerEnv } from "../config/env.js";
import { registerFontsRoutes } from "./fonts.js";
import { registerHealthRoutes } from "./health.js";
import { registerImageModelRoutes } from "./image-models.js";
import { registerVideoModelRoutes } from "./video-models.js";

const undiciFetch = vi.hoisted(() => vi.fn());
vi.mock("undici", () => ({
  ProxyAgent: class ProxyAgent {},
  fetch: undiciFetch,
}));

const apps: Array<ReturnType<typeof Fastify>> = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  for (const app of apps.splice(0)) await app.close();
});

function env(overrides: Partial<ReturnType<typeof loadServerEnv>> = {}) {
  return loadServerEnv({ version: "test-version", ...overrides }, {});
}

function auth(user: unknown = null) {
  return { authenticate: vi.fn(async () => user) } as never;
}

function viewerService() {
  return {
    ensureViewer: vi.fn(async () => ({
      membership: {
        role: "owner",
        userId: "user-1",
        workspaceId: "workspace-1",
      },
      profile: {
        avatarUrl: null,
        displayName: "Maker",
        email: "maker@example.com",
        id: "user-1",
      },
      workspace: {
        id: "workspace-1",
        name: "Maker",
        ownerUserId: "user-1",
        type: "personal",
      },
    })),
  } as never;
}

describe("basic public and model routes", () => {
  it("returns the health contract", async () => {
    const app = Fastify();
    apps.push(app);
    await registerHealthRoutes(app, env());

    const response = await app.inject({ method: "GET", url: "/api/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      ok: true,
      service: "loomic-server",
      version: "test-version",
    });
  });

  it("loads, caches, searches, and filters Google fonts", async () => {
    undiciFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          items: [
            { category: "sans-serif", family: "Inter", variants: ["400"] },
            { category: "serif", family: "Merriweather", variants: ["700"] },
          ],
        }),
        { status: 200 },
      ),
    );
    const app = Fastify();
    apps.push(app);
    await registerFontsRoutes(app, {
      env: env({ googleFontsApiKey: "fonts-key" }),
    });

    const first = await app.inject({ method: "GET", url: "/api/fonts" });
    const filtered = await app.inject({
      method: "GET",
      url: "/api/fonts?search=inter&category=sans-serif",
    });

    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({
      fonts: [
        { category: "sans-serif", family: "Inter", variants: ["400"] },
        { category: "serif", family: "Merriweather", variants: ["700"] },
      ],
    });
    expect(filtered.json()).toEqual({
      fonts: [{ category: "sans-serif", family: "Inter", variants: ["400"] }],
    });
    expect(undiciFetch).toHaveBeenCalledTimes(1);
  });

  it("returns an empty font list when Google rejects the request", async () => {
    undiciFetch.mockResolvedValueOnce(new Response(null, { status: 500 }));
    const app = Fastify();
    apps.push(app);
    await registerFontsRoutes(app, {
      env: env({ googleFontsApiKey: "fonts-key" }),
    });

    const response = await app.inject({ method: "GET", url: "/api/fonts" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      fonts: [
        { category: "sans-serif", family: "Inter", variants: ["400"] },
        { category: "serif", family: "Merriweather", variants: ["700"] },
      ],
    });
  });

  it("annotates image and video models for unauthenticated viewers", async () => {
    const app = Fastify();
    apps.push(app);
    await registerImageModelRoutes(app, {
      auth: auth(),
      creditService: {} as never,
      viewerService: viewerService(),
    });
    await registerVideoModelRoutes(app, {
      auth: auth(),
      creditService: {} as never,
      viewerService: viewerService(),
    });

    const [images, videos] = await Promise.all([
      app.inject({ method: "GET", url: "/api/image-models" }),
      app.inject({ method: "GET", url: "/api/video-models" }),
    ]);

    expect(images.statusCode).toBe(200);
    expect(videos.statusCode).toBe(200);
    expect(images.json().models).toEqual(expect.any(Array));
    expect(videos.json().models).toEqual(expect.any(Array));
    expect(
      images
        .json()
        .models.every((model: { accessible: boolean }) => !model.accessible),
    ).toBe(true);
    expect(
      videos
        .json()
        .models.every((model: { accessible: boolean }) => !model.accessible),
    ).toBe(true);
  });

  it("keeps model listing available when authentication lookup fails", async () => {
    const app = Fastify();
    apps.push(app);
    const failingAuth = {
      authenticate: vi.fn(async () => {
        throw new Error("auth unavailable");
      }),
    } as never;
    await registerImageModelRoutes(app, {
      auth: failingAuth,
      creditService: {} as never,
      viewerService: viewerService(),
    });

    const response = await app.inject({
      method: "GET",
      url: "/api/image-models",
    });
    expect(response.statusCode).toBe(200);
  });
});
