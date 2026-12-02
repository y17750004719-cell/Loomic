// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  fetchProjects: vi.fn(),
  session: { access_token: "token" } as { access_token: string } | null,
}));

vi.mock("next/link", () => ({
  default: ({
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props}>{children}</a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("framer-motion", () => ({
  motion: new Proxy({}, { get: () => "div" }),
}));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ session: state.session }),
}));
vi.mock("@/lib/server-api", () => ({ fetchProjects: state.fetchProjects }));
vi.mock("@/hooks/use-create-project", () => ({
  useCreateProject: () => ({ create: vi.fn(), creating: false }),
}));
vi.mock("@/hooks/use-delete-project", () => ({
  useDeleteProject: () => ({
    pendingId: null,
    deleting: false,
    requestDelete: vi.fn(),
    confirmDelete: vi.fn(),
    cancelDelete: vi.fn(),
  }),
}));
vi.mock("@/hooks/use-image-attachments", () => ({
  useImageAttachments: () => ({
    attachments: [],
    readyAttachments: [],
    isUploading: false,
    addFiles: vi.fn(),
    removeAttachment: vi.fn(),
    clearAll: vi.fn(),
  }),
}));
vi.mock("@/components/home-discovery-gallery", () => ({
  HomeDiscoveryGallery: () => null,
}));
vi.mock("@/components/home-example-browser", () => ({
  HomeExampleBrowser: () => null,
}));
vi.mock("@/components/home-prompt", () => ({ HomePrompt: () => null }));
vi.mock("@/components/icons/loomic-logo", () => ({ LoomicLogo: () => null }));
vi.mock("@/components/loading-screen", () => ({ LoadingScreen: () => null }));
vi.mock("@/components/skeletons/home-skeleton", () => ({
  HomeProjectsSkeleton: () => <div>projects loading</div>,
}));
vi.mock("@/components/delete-project-dialog", () => ({
  DeleteProjectDialog: () => null,
}));

import HomePage from "@/app/(workspace)/home/page";

const project = {
  id: "project-1",
  name: "Poster",
  updatedAt: "2026-10-18T00:00:00.000Z",
  thumbnailUrl: null,
  primaryCanvas: { id: "canvas-1" },
};

afterEach(() => {
  cleanup();
  state.session = { access_token: "token" };
  vi.resetAllMocks();
});

describe("home recent projects recovery", () => {
  it("shows an error and retries after the first request fails", async () => {
    state.fetchProjects.mockRejectedValueOnce(new Error("Failed to fetch"));
    state.fetchProjects.mockResolvedValueOnce({ projects: [project] });
    render(<HomePage />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "最近项目加载失败",
    );
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("Poster")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the existing list when a later request fails", async () => {
    state.fetchProjects.mockResolvedValueOnce({ projects: [project] });
    state.fetchProjects.mockRejectedValueOnce(new Error("Failed to fetch"));
    render(<HomePage />);
    expect(await screen.findByText("Poster")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "刷新最近项目" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Poster")).toBeInTheDocument();
  });

  it("waits for an access token before starting the initial request", async () => {
    state.session = null;
    state.fetchProjects.mockResolvedValue({ projects: [project] });
    const view = render(<HomePage />);
    expect(state.fetchProjects).not.toHaveBeenCalled();
    state.session = { access_token: "token" };
    view.rerender(<HomePage />);
    await waitFor(() =>
      expect(state.fetchProjects).toHaveBeenCalledWith("token"),
    );
    expect(await screen.findByText("Poster")).toBeInTheDocument();
  });

  it("retries the initial request after StrictMode remount without accepting stale data", async () => {
    const freshProject = { ...project, id: "project-2", name: "Fresh" };
    const staleProject = { ...project, id: "project-3", name: "Stale" };
    let resolveFirstRequest: (value: { projects: (typeof project)[] }) => void =
      () => {};
    state.fetchProjects.mockResolvedValue({ projects: [freshProject] });
    state.fetchProjects.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirstRequest = resolve;
        }),
    );
    state.fetchProjects.mockResolvedValueOnce({ projects: [freshProject] });

    render(
      <StrictMode>
        <HomePage />
      </StrictMode>,
    );

    expect(state.fetchProjects).toHaveBeenCalledTimes(2);
    expect(await screen.findByText("Fresh")).toBeInTheDocument();
    expect(screen.queryByText("projects loading")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "刷新最近项目" })).toBeEnabled();

    await act(async () => {
      resolveFirstRequest({ projects: [staleProject] });
    });

    expect(screen.getByText("Fresh")).toBeInTheDocument();
    expect(screen.queryByText("Stale")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "刷新最近项目" }));
    expect(state.fetchProjects).toHaveBeenCalledTimes(3);
  });
});
