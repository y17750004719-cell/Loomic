import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

import { registerBrandKitRoutes } from "./brand-kits.js";
import { registerChatRoutes } from "./chat.js";
import { registerCreditRoutes } from "./credits.js";
import { registerGenerateRoutes } from "./generate.js";
import { registerJobRoutes } from "./jobs.js";
import { registerPaymentRoutes } from "./payments.js";
import { registerProjectRoutes } from "./projects.js";
import { registerSettingsRoutes } from "./settings.js";
import { registerMarketplaceRoutes } from "./skills-marketplace.js";
import { registerSkillRoutes } from "./skills.js";
import { registerUploadRoutes } from "./uploads.js";
import { registerViewerRoutes } from "./viewer.js";

const apps: Array<ReturnType<typeof Fastify>> = [];
const user = {
  accessToken: "access-token",
  email: "maker@example.com",
  id: "00000000-0000-0000-0000-000000000002",
};
const viewer = {
  membership: {
    role: "owner",
    userId: user.id,
    workspaceId: "00000000-0000-0000-0000-000000000003",
  },
  profile: {
    avatarUrl: null,
    displayName: "Maker",
    email: "maker@example.com",
    id: user.id,
  },
  workspace: {
    id: "00000000-0000-0000-0000-000000000003",
    name: "Maker",
    ownerUserId: user.id,
    type: "personal",
  },
};
const iso = "2026-10-18T00:00:00.000Z";

afterEach(async () => {
  vi.restoreAllMocks();
  for (const app of apps.splice(0)) await app.close();
});

function auth(value: unknown = user) {
  return { authenticate: vi.fn(async () => value) } as never;
}

function viewerService() {
  return { ensureViewer: vi.fn(async () => viewer) } as never;
}

function app() {
  const instance = Fastify();
  apps.push(instance);
  return instance;
}

function chain(result: Record<string, unknown> = { data: null, error: null }) {
  // biome-ignore lint/suspicious/noExplicitAny: dynamic Supabase query test double
  const query: Record<string, any> = {};
  for (const method of [
    "select",
    "order",
    "eq",
    "is",
    "insert",
    "update",
    "upsert",
  ]) {
    query[method] = vi.fn(() => query);
  }
  query.maybeSingle = vi.fn(async () => result);
  query.single = vi.fn(async () => result);
  return query;
}

function clientFor(
  result: Record<string, unknown> = { data: [], error: null },
) {
  const query = chain(result);
  return { from: vi.fn(() => query), rpc: vi.fn(async () => result) } as never;
}

const balance = { balance: 42, dailyClaimed: false, plan: "free" };
const session = { id: "session-1", title: "Canvas chat", updatedAt: iso };
const message = {
  content: "hello",
  createdAt: iso,
  id: "message-1",
  role: "user",
};
const project = {
  createdAt: iso,
  description: null,
  id: "project-1",
  name: "Project",
  primaryCanvas: { id: "canvas-1", isPrimary: true, name: "Main" },
  slug: "project",
  updatedAt: iso,
  workspace: viewer.workspace,
};
const job = {
  attempt_count: 0,
  canceled_at: null,
  canvas_id: null,
  completed_at: null,
  created_at: iso,
  created_by: user.id,
  error_code: null,
  error_message: null,
  failed_at: null,
  id: "00000000-0000-0000-0000-000000000001",
  job_type: "image_generation",
  max_attempts: 3,
  payload: { prompt: "sunrise" },
  project_id: null,
  queue_name: "generation",
  result: null,
  session_id: null,
  started_at: null,
  status: "queued",
  thread_id: null,
  updated_at: iso,
  workspace_id: viewer.workspace.id,
};
const kit = {
  assets: [],
  cover_url: null,
  created_at: iso,
  guidance_text: null,
  id: "kit-1",
  is_default: true,
  name: "Default",
  updated_at: iso,
};
const kitSummary = {
  asset_counts: { color: 0, font: 0, image: 0, logo: 0 },
  created_at: iso,
  cover_url: null,
  id: "kit-1",
  is_default: true,
  name: "Default",
  updated_at: iso,
};
const skillRow = {
  author: "Maker",
  category: "custom",
  created_at: iso,
  created_by: user.id,
  description: "A skill",
  icon_name: null,
  id: "skill-1",
  is_featured: false,
  license: null,
  metadata: {},
  name: "Skill",
  package_name: null,
  slug: "skill",
  source: "user",
  source_url: null,
  skill_content: "Do work",
  updated_at: iso,
  version: "1.0.0",
};

describe("remaining HTTP routes", () => {
  it("serves credits, settings, payments, and viewer flows", async () => {
    const instance = app();
    const creditService = {
      claimDailyCredits: vi.fn(async () => ({ balance: 92, success: true })),
      getBalance: vi.fn(async () => balance),
      getSubscription: vi.fn(async () => ({
        billingPeriod: null,
        canceledAt: null,
        currentPeriodEnd: null,
        currentPeriodStart: null,
        plan: "free",
        stripeCustomerId: null,
        stripeSubscriptionId: null,
      })),
      getTransactions: vi.fn(async () => []),
      updatePlan: vi.fn(async () => undefined),
    };
    await registerCreditRoutes(instance, {
      auth: auth(),
      creditService: creditService as never,
      viewerService: viewerService(),
    });
    await registerSettingsRoutes(instance, {
      auth: auth(),
      settingsService: {
        getWorkspaceSettings: vi.fn(async () => ({ defaultModel: "model-a" })),
        updateWorkspaceSettings: vi.fn(async () => ({
          defaultModel: "model-b",
        })),
      } as never,
      viewerService: viewerService(),
    });
    await registerPaymentRoutes(instance, {
      auth: auth(),
      paymentService: {
        cancelSubscription: vi.fn(async () => undefined),
        changePlan: vi.fn(async () => undefined),
        createCheckout: vi.fn(async () => ({
          checkoutUrl: "https://checkout",
        })),
        getSubscriptionStatus: vi.fn(async () => ({
          plan: "free",
          status: "active",
        })),
      } as never,
      viewerService: viewerService(),
    });
    const client = clientFor({
      data: {
        avatar_url: null,
        display_name: "New name",
        email: user.email,
        id: user.id,
      },
      error: null,
    });
    await registerViewerRoutes(instance, {
      auth: auth(),
      createUserClient: () => client,
      creditService: creditService as never,
      viewerService: viewerService(),
    });

    expect(
      (await instance.inject({ method: "GET", url: "/api/credits" }))
        .statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "GET",
          url: "/api/credits/transactions?limit=2",
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "POST",
          url: "/api/credits/claim-daily",
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "POST",
          url: "/api/credits/admin/set-plan",
          payload: { plan: "pro" },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await instance.inject({ method: "GET", url: "/api/workspace/settings" }))
        .statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "PUT",
          url: "/api/workspace/settings",
          payload: { defaultModel: "model-b" },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "POST",
          url: "/api/payments/checkout",
          payload: { billingPeriod: "monthly", plan: "pro" },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "GET",
          url: "/api/payments/subscription",
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await instance.inject({ method: "POST", url: "/api/payments/cancel" }))
        .statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "POST",
          url: "/api/payments/change-plan",
          payload: { billingPeriod: "yearly", plan: "ultra" },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await instance.inject({ method: "GET", url: "/api/viewer" })).statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "PATCH",
          url: "/api/viewer/profile",
          payload: { displayName: "New name" },
        })
      ).statusCode,
    ).toBe(200);
  });

  it("serves project, chat, job, and brand kit flows", async () => {
    const instance = app();
    const projectService = {
      archiveProject: vi.fn(async () => undefined),
      createProject: vi.fn(async () => project),
      getProject: vi.fn(async () => ({
        brand_kit_id: null,
        created_at: iso,
        description: null,
        id: "project-1",
        name: "Project",
        slug: "project",
        updated_at: iso,
        workspace_id: viewer.workspace.id,
      })),
      listProjects: vi.fn(async () => [project]),
      updateProject: vi.fn(async () => undefined),
    };
    await registerProjectRoutes(instance, {
      auth: auth(),
      projectService: projectService as never,
    });
    const chatService = {
      createMessage: vi.fn(async () => message),
      createSession: vi.fn(async () => session),
      deleteSession: vi.fn(async () => undefined),
      listMessages: vi.fn(async () => [message]),
      listSessions: vi.fn(async () => [session]),
      updateSessionTitle: vi.fn(async () => undefined),
    };
    await registerChatRoutes(instance, {
      auth: auth(),
      chatService: chatService as never,
    });
    const jobService = {
      cancelJob: vi.fn(async () => job),
      createJob: vi.fn(async () => job),
      getJob: vi.fn(async () => job),
      listJobs: vi.fn(async () => [job]),
      setCreditsInfo: vi.fn(async () => undefined),
    };
    await registerJobRoutes(instance, {
      auth: auth(),
      jobService: jobService as never,
      viewerService: viewerService(),
    });
    const brandKitService = {
      createAsset: vi.fn(async () => ({
        asset_type: "color",
        created_at: iso,
        display_name: "Primary",
        file_url: null,
        id: "asset-1",
        metadata: {},
        role: null,
        sort_order: 0,
        text_content: "#fff",
        updated_at: iso,
      })),
      createKit: vi.fn(async () => kit),
      deleteAsset: vi.fn(async () => undefined),
      deleteKit: vi.fn(async () => undefined),
      duplicateKit: vi.fn(async () => kit),
      getKit: vi.fn(async () => kit),
      listKits: vi.fn(async () => [kitSummary]),
      updateAsset: vi.fn(async () => ({
        asset_type: "color",
        created_at: iso,
        display_name: "Primary",
        file_url: null,
        id: "asset-1",
        metadata: {},
        role: null,
        sort_order: 1,
        text_content: "#000",
        updated_at: iso,
      })),
      updateKit: vi.fn(async () => kit),
    };
    await registerBrandKitRoutes(instance, {
      auth: auth(),
      brandKitService: brandKitService as never,
    });

    expect(
      (await instance.inject({ method: "GET", url: "/api/projects" }))
        .statusCode,
    ).toBe(200);
    expect(
      (await instance.inject({ method: "GET", url: "/api/projects/project-1" }))
        .statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "POST",
          url: "/api/projects",
          payload: { name: "Project" },
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await instance.inject({
          method: "PATCH",
          url: "/api/projects/project-1",
          payload: { name: "Updated" },
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await instance.inject({
          method: "DELETE",
          url: "/api/projects/project-1",
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await instance.inject({
          method: "GET",
          url: "/api/canvases/canvas-1/sessions",
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "POST",
          url: "/api/canvases/canvas-1/sessions",
          payload: { title: "New" },
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await instance.inject({
          method: "PATCH",
          url: "/api/sessions/session-1",
          payload: { title: "Renamed" },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "DELETE",
          url: "/api/sessions/session-1",
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "GET",
          url: "/api/sessions/session-1/messages",
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "POST",
          url: "/api/sessions/session-1/messages",
          payload: { content: "hello", role: "user" },
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await instance.inject({
          method: "POST",
          url: "/api/jobs/image-generation",
          payload: { prompt: "sunrise" },
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await instance.inject({
          method: "POST",
          url: "/api/jobs/video-generation",
          payload: { prompt: "sunrise" },
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (await instance.inject({ method: "GET", url: "/api/jobs/job-1" }))
        .statusCode,
    ).toBe(200);
    expect(
      (await instance.inject({ method: "GET", url: "/api/jobs" })).statusCode,
    ).toBe(200);
    expect(
      (await instance.inject({ method: "POST", url: "/api/jobs/job-1/cancel" }))
        .statusCode,
    ).toBe(200);
    expect(
      (await instance.inject({ method: "GET", url: "/api/brand-kits" }))
        .statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "POST",
          url: "/api/brand-kits",
          payload: { name: "Default" },
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (await instance.inject({ method: "GET", url: "/api/brand-kits/kit-1" }))
        .statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "PATCH",
          url: "/api/brand-kits/kit-1",
          payload: { name: "Updated" },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "POST",
          url: "/api/brand-kits/kit-1/duplicate",
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await instance.inject({
          method: "DELETE",
          url: "/api/brand-kits/kit-1",
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await instance.inject({
          method: "POST",
          url: "/api/brand-kits/kit-1/assets",
          payload: {
            asset_type: "color",
            display_name: "Primary",
            text_content: "#fff",
          },
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await instance.inject({
          method: "PATCH",
          url: "/api/brand-kits/kit-1/assets/asset-1",
          payload: { sort_order: 1 },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "DELETE",
          url: "/api/brand-kits/kit-1/assets/asset-1",
        })
      ).statusCode,
    ).toBe(204);
  });

  it("covers upload, skill, marketplace, and generation boundary responses", async () => {
    const instance = app();
    const client = clientFor({ data: [skillRow], error: null });
    await registerUploadRoutes(instance, {
      auth: auth(),
      uploadService: {
        deleteAsset: vi.fn(async () => undefined),
        getAssetUrl: vi.fn(async () => "https://asset"),
        uploadFile: vi.fn(),
      } as never,
      viewerService: viewerService(),
    });
    await registerSkillRoutes(instance, {
      auth: auth(),
      createUserClient: () => client,
      viewerService: viewerService(),
    });
    await registerMarketplaceRoutes(instance, {
      auth: auth(),
      createUserClient: () => client,
      viewerService: viewerService(),
    });
    await registerGenerateRoutes(instance, {
      auth: auth(),
      uploadService: {} as never,
      viewerService: viewerService(),
    });

    expect(
      (
        await instance.inject({
          method: "GET",
          url: "/api/uploads/asset-1/url",
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await instance.inject({ method: "DELETE", url: "/api/uploads/asset-1" }))
        .statusCode,
    ).toBe(200);
    expect(
      (await instance.inject({ method: "GET", url: "/api/skills" })).statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "GET",
          url: "/api/skills/skill-1/files",
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await instance.inject({
          method: "GET",
          url: "/api/skills/marketplace/detail",
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await instance.inject({
          method: "POST",
          url: "/api/skills/marketplace/install",
          payload: {},
        })
      ).statusCode,
    ).toBe(500);
    expect(
      (
        await instance.inject({
          method: "POST",
          url: "/api/agent/generate-image",
          payload: {},
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await instance.inject({
          method: "POST",
          url: "/api/agent/generate-video",
          payload: { prompt: "x" },
        })
      ).statusCode,
    ).toBe(503);
  });

  it("returns unauthorized consistently across protected route groups", async () => {
    const instance = app();
    const noAuth = auth(null);
    await registerCreditRoutes(instance, {
      auth: noAuth,
      creditService: {} as never,
      viewerService: viewerService(),
    });
    await registerPaymentRoutes(instance, {
      auth: noAuth,
      paymentService: {} as never,
      viewerService: viewerService(),
    });
    await registerProjectRoutes(instance, {
      auth: noAuth,
      projectService: {} as never,
    });
    await registerUploadRoutes(instance, {
      auth: noAuth,
      uploadService: {} as never,
      viewerService: viewerService(),
    });
    await registerSkillRoutes(instance, {
      auth: noAuth,
      createUserClient: () => clientFor(),
      viewerService: viewerService(),
    });
    const responses = await Promise.all([
      instance.inject({ method: "GET", url: "/api/credits" }),
      instance.inject({ method: "GET", url: "/api/payments/subscription" }),
      instance.inject({ method: "GET", url: "/api/projects" }),
      instance.inject({ method: "GET", url: "/api/uploads/asset-1/url" }),
      instance.inject({ method: "GET", url: "/api/skills" }),
    ]);
    expect(responses.map((response) => response.statusCode)).toEqual([
      401, 401, 401, 401, 401,
    ]);
  });
});
