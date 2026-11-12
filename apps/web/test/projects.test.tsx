// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockPush = vi.fn();
const mockReplace = vi.fn();
const mockRouter = { push: mockPush, replace: mockReplace };
vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => mockRouter),
}));

const mockSignOut = vi.fn();
const mockUser = { id: "u1", email: "test@test.com" };
const mockSession = { access_token: "token_123" };
const mockAuthValue = {
  user: mockUser,
  session: mockSession,
  loading: false,
  signOut: mockSignOut,
};
vi.mock("../src/lib/auth-context", () => ({
  useAuth: vi.fn(() => mockAuthValue),
}));

const mockFetch = vi.fn();
globalThis.fetch = mockFetch;

import ProjectsPage from "../src/app/(workspace)/projects/page";
import { ToastProvider } from "../src/components/toast";

const viewerResponse = {
  profile: {
    id: "u1",
    email: "test@test.com",
    displayName: "Test",
    avatarUrl: null,
  },
  workspace: {
    id: "w1",
    name: "My Workspace",
    type: "personal",
    ownerUserId: "u1",
  },
  membership: { workspaceId: "w1", userId: "u1", role: "owner" },
};

const workspace = {
  id: "w1",
  name: "My Workspace",
  type: "personal",
  ownerUserId: "u1",
};

const projectsResponse = {
  projects: [
    {
      id: "p1",
      name: "Brand System",
      slug: "brand-system",
      description: "Primary brand project",
      workspace,
      primaryCanvas: { id: "c1", name: "Main Canvas", isPrimary: true },
      createdAt: "2026-03-23T00:00:00Z",
      updatedAt: "2026-03-23T10:00:00Z",
    },
    {
      id: "p2",
      name: "App Redesign",
      slug: "app-redesign",
      description: null,
      workspace,
      primaryCanvas: { id: "c2", name: "Main Canvas", isPrimary: true },
      createdAt: "2026-03-22T00:00:00Z",
      updatedAt: "2026-03-22T00:00:00Z",
    },
  ],
};

const createdProjectResponse = {
  project: {
    id: "p3",
    name: "Untitled",
    slug: "untitled",
    description: null,
    workspace,
    primaryCanvas: { id: "c3", name: "Main Canvas", isPrimary: true },
    createdAt: "2026-03-24T00:00:00Z",
    updatedAt: "2026-03-24T00:00:00Z",
  },
};

/**
 * URL-based mock that always returns success for viewer/projects.
 * Handles React 19 double-effect invocation in tests.
 */
function mockSuccessfulLoad(projectsOverride?: unknown) {
  mockFetch.mockImplementation((url: string) => {
    if (url.includes("/api/viewer")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => viewerResponse,
      });
    }
    if (url.includes("/api/projects")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => projectsOverride ?? projectsResponse,
      });
    }
    return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
  });
}

function renderProjectsPage() {
  return render(
    <ToastProvider>
      <ProjectsPage />
    </ToastProvider>,
  );
}

describe("Projects page", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SERVER_BASE_URL", "http://localhost:3001");
    vi.stubGlobal("open", vi.fn());
    Object.defineProperty(window, "open", {
      configurable: true,
      value: vi.fn(() => ({ location: { href: "" }, close: vi.fn() })),
    });
  });

  it("renders the project grid and project list", async () => {
    mockSuccessfulLoad();
    renderProjectsPage();

    expect(await screen.findByText("项目")).toBeInTheDocument();
    // Project names appear in both sidebar (recent) and project list
    const brandItems = await screen.findAllByText("Brand System");
    expect(brandItems.length).toBeGreaterThanOrEqual(1);
    const redesignItems = await screen.findAllByText("App Redesign");
    expect(redesignItems.length).toBeGreaterThanOrEqual(1);
  });

  it("keeps the create card when there are no projects", async () => {
    mockSuccessfulLoad({ projects: [] });
    renderProjectsPage();

    expect(await screen.findByText("新建项目")).toBeInTheDocument();
  });

  it("starts project creation on the create card", async () => {
    mockFetch.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes("/api/viewer")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => viewerResponse,
        });
      }
      if (url.includes("/api/projects") && init?.method === "POST") {
        return Promise.resolve({
          ok: true,
          status: 201,
          json: async () => createdProjectResponse,
        });
      }
      if (url.includes("/api/projects")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => projectsResponse,
        });
      }
      return Promise.resolve({
        ok: false,
        status: 404,
        json: async () => ({}),
      });
    });
    renderProjectsPage();

    await userEvent.click(
      await screen.findByRole("button", { name: /新建项目/i }),
    );
    await waitFor(() =>
      expect(window.open).toHaveBeenCalledWith("/loading-preview", "_blank"),
    );
    await waitFor(() =>
      expect(
        vi.mocked(window.open).mock.results.at(-1)?.value?.location.href,
      ).toBe("/workflow?id=c3"),
    );
  });

  it("shows a retryable error on 401 from fetchViewer without leaving local mode", async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.includes("/api/viewer")) {
        return Promise.resolve({
          ok: false,
          status: 401,
          json: async () => ({
            error: { code: "unauthorized", message: "Bad token" },
          }),
        });
      }
      return Promise.resolve({
        ok: false,
        status: 404,
        json: async () => ({}),
      });
    });

    renderProjectsPage();
    expect(
      await screen.findByRole("button", { name: "Retry" }),
    ).toBeInTheDocument();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("shows error banner with retry on 500 from fetchViewer — does NOT redirect", async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.includes("/api/viewer")) {
        return Promise.resolve({
          ok: false,
          status: 500,
          json: async () => ({
            error: { code: "bootstrap_failed", message: "Server error" },
          }),
        });
      }
      return Promise.resolve({
        ok: false,
        status: 404,
        json: async () => ({}),
      });
    });

    renderProjectsPage();
    expect(await screen.findByText(/failed to load/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("shows a retryable error on 401 from fetchProjects without leaving local mode", async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.includes("/api/viewer")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => viewerResponse,
        });
      }
      if (url.includes("/api/projects")) {
        return Promise.resolve({
          ok: false,
          status: 401,
          json: async () => ({
            error: { code: "unauthorized", message: "Bad token" },
          }),
        });
      }
      return Promise.resolve({
        ok: false,
        status: 404,
        json: async () => ({}),
      });
    });

    renderProjectsPage();
    expect(
      await screen.findByRole("button", { name: "Retry" }),
    ).toBeInTheDocument();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("shows a toast when project creation returns a conflict", async () => {
    mockSuccessfulLoad();
    renderProjectsPage();

    mockFetch.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes("/api/projects") && init?.method === "POST") {
        return Promise.resolve({
          ok: false,
          status: 409,
          json: async () => ({
            error: { code: "project_slug_taken", message: "Slug taken." },
          }),
        });
      }
      // Keep returning success for any background refetch
      if (url.includes("/api/viewer")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => viewerResponse,
        });
      }
      if (url.includes("/api/projects")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => projectsResponse,
        });
      }
      return Promise.resolve({
        ok: false,
        status: 404,
        json: async () => ({}),
      });
    });

    await userEvent.click(
      await screen.findByRole("button", { name: /新建项目/i }),
    );
    expect(await screen.findByText("项目创建失败")).toBeInTheDocument();
  });

  it("shows a toast when project creation fails", async () => {
    mockSuccessfulLoad();
    renderProjectsPage();

    mockFetch.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes("/api/projects") && init?.method === "POST") {
        return Promise.resolve({
          ok: false,
          status: 500,
          json: async () => ({
            error: { code: "project_create_failed", message: "Create failed." },
          }),
        });
      }
      if (url.includes("/api/viewer")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => viewerResponse,
        });
      }
      if (url.includes("/api/projects")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => projectsResponse,
        });
      }
      return Promise.resolve({
        ok: false,
        status: 404,
        json: async () => ({}),
      });
    });

    await userEvent.click(
      await screen.findByRole("button", { name: /新建项目/i }),
    );
    expect(await screen.findByText("项目创建失败")).toBeInTheDocument();
  });
});
