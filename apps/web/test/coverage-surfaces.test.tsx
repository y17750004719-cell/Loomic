// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import type { BrandKitEditor as BrandKitEditorComponent } from "@/components/brand-kit/brand-kit-editor";
import type { BrandKitSidebar as BrandKitSidebarComponent } from "@/components/brand-kit/brand-kit-sidebar";

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.stubGlobal(
  "IntersectionObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const homeApi = vi.hoisted(() => ({
  fetchProjects: vi.fn(),
  importSkillFromUrl: vi.fn(),
}));

const homeHooks = vi.hoisted(() => ({
  create: vi.fn(),
  requestDelete: vi.fn(),
  confirmDelete: vi.fn(),
  cancelDelete: vi.fn(),
  clearAll: vi.fn(),
  addFiles: vi.fn(),
  removeAttachment: vi.fn(),
}));

vi.mock("next/image", () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => (
    <img {...props} alt={props.alt ?? ""} />
  ),
}));
vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "light", setTheme: vi.fn() }),
}));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({
    session: { access_token: "token" },
    signOut: vi.fn(),
  }),
}));
vi.mock("@/lib/server-api", () => ({
  fetchProjects: homeApi.fetchProjects,
  importSkillFromUrl: homeApi.importSkillFromUrl,
  ApiAuthError: class ApiAuthError extends Error {},
  ApiApplicationError: class ApiApplicationError extends Error {},
}));
vi.mock("@/components/toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/hooks/use-create-project", () => ({
  useCreateProject: () => ({ create: homeHooks.create, creating: false }),
}));
vi.mock("@/hooks/use-delete-project", () => ({
  useDeleteProject: () => ({
    pendingId: "project-1",
    deleting: false,
    requestDelete: homeHooks.requestDelete,
    confirmDelete: homeHooks.confirmDelete,
    cancelDelete: homeHooks.cancelDelete,
  }),
}));
vi.mock("@/hooks/use-image-attachments", () => ({
  useImageAttachments: () => ({
    attachments: [],
    readyAttachments: [],
    isUploading: false,
    addFiles: homeHooks.addFiles,
    removeAttachment: homeHooks.removeAttachment,
    clearAll: homeHooks.clearAll,
  }),
}));
vi.mock("@/components/home-prompt", () => ({
  HomePrompt: ({ onSubmit }: { onSubmit: (prompt: string) => void }) => (
    <button type="button" onClick={() => onSubmit("make a poster")}>
      submit prompt
    </button>
  ),
}));
vi.mock("@/components/home-example-browser", () => ({
  HomeExampleBrowser: ({
    onExampleSelect,
  }: { onExampleSelect: (value: { prompt: string }) => void }) => (
    <button
      type="button"
      onClick={() => onExampleSelect({ prompt: "seed prompt" })}
    >
      choose example
    </button>
  ),
}));
vi.mock("@/components/home-discovery-gallery", () => ({
  HomeDiscoveryGallery: ({
    onCaseSelect,
  }: { onCaseSelect: (value: { prompt: string }) => void }) => (
    <button
      type="button"
      onClick={() => onCaseSelect({ prompt: "case prompt" })}
    >
      choose case
    </button>
  ),
}));
vi.mock("@/components/delete-project-dialog", () => ({
  DeleteProjectDialog: ({
    onConfirm,
    onCancel,
  }: { onConfirm: () => void; onCancel: () => void }) => (
    <div>
      <button type="button" onClick={onConfirm}>
        confirm delete
      </button>
      <button type="button" onClick={onCancel}>
        cancel delete
      </button>
    </div>
  ),
}));
vi.mock("@/components/skeletons/home-skeleton", () => ({
  HomeProjectsSkeleton: () => <div>projects loading</div>,
}));
vi.mock("@/components/loading-screen", () => ({
  LoadingScreen: () => <div>loading screen</div>,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const brandApi = vi.hoisted(() => ({
  createBrandKit: vi.fn(),
  createBrandKitAsset: vi.fn(),
  deleteBrandKit: vi.fn(),
  deleteBrandKitAsset: vi.fn(),
  duplicateBrandKit: vi.fn(),
  fetchBrandKit: vi.fn(),
  fetchBrandKits: vi.fn(),
  updateBrandKit: vi.fn(),
  updateBrandKitAsset: vi.fn(),
  uploadBrandKitAsset: vi.fn(),
}));

vi.mock("@/lib/brand-kit-api", () => brandApi);
vi.mock("@/components/skeletons/brand-kit-skeleton", () => ({
  BrandKitSkeleton: () => <div>brand loading</div>,
}));
vi.mock("@/components/brand-kit/brand-kit-sidebar", () => ({
  BrandKitSidebar: ({
    onCreateKit,
    onSelectKit,
    onDeleteKit,
  }: Parameters<typeof BrandKitSidebarComponent>[0]) => (
    <div>
      <button type="button" onClick={onCreateKit}>
        new kit
      </button>
      <button type="button" onClick={() => onSelectKit("kit-1")}>
        select kit
      </button>
      <button type="button" onClick={() => onDeleteKit("kit-1")}>
        delete sidebar kit
      </button>
    </div>
  ),
}));
vi.mock("@/components/brand-kit/brand-kit-editor", () => ({
  BrandKitEditor: ({
    onUpdateKit,
    onDeleteKit,
    onDuplicateKit,
    onAddAsset,
    onUpdateAsset,
    onDeleteAsset,
    onUploadAsset,
  }: Parameters<typeof BrandKitEditorComponent>[0]) => (
    <div>
      <button type="button" onClick={() => onUpdateKit({ name: "Updated" })}>
        update kit
      </button>
      <button type="button" onClick={onDeleteKit}>
        delete kit
      </button>
      <button type="button" onClick={onDuplicateKit}>
        duplicate kit
      </button>
      <button
        type="button"
        onClick={() => onAddAsset("color", "Primary", "#fff")}
      >
        add asset
      </button>
      <button
        type="button"
        onClick={() => onUpdateAsset("asset-1", { display_name: "Renamed" })}
      >
        update asset
      </button>
      <button type="button" onClick={() => onDeleteAsset("asset-1")}>
        delete asset
      </button>
      <button
        type="button"
        onClick={() =>
          onUploadAsset(
            "logo",
            new File(["x"], "logo.png", { type: "image/png" }),
          )
        }
      >
        upload asset
      </button>
    </div>
  ),
}));
vi.mock("@/components/brand-kit/empty-state", () => ({
  EmptyState: ({ onCreateKit }: { onCreateKit: () => void }) => (
    <button type="button" onClick={onCreateKit}>
      empty create
    </button>
  ),
}));

import HomePage from "@/app/(workspace)/home/page";
import { BrandKitPage } from "@/components/brand-kit/brand-kit-page";
import { FeatureShowcase } from "@/components/landing/feature-showcase";
import { FloatingNav } from "@/components/landing/floating-nav";
import { HeroSection } from "@/components/landing/hero-section";
import { ShowcaseGallery } from "@/components/landing/showcase-gallery";
import { TypewriterText } from "@/components/landing/typewriter";
import { ImportPanel } from "@/components/skills/import-panel";
import {
  MarketplaceDetailDialog,
  MarketplaceSkillCard,
} from "@/components/skills/marketplace-parts";
import { SkillCard } from "@/components/skills/skill-card";
import { SkillDetailDialog } from "@/components/skills/skill-detail-dialog";

const kitSummary = {
  id: "kit-1",
  name: "Studio",
  is_default: true,
  cover_url: null,
  asset_count: 1,
  updated_at: "2026-10-18T00:00:00.000Z",
};
const kitDetail = {
  ...kitSummary,
  guidance_text: "Keep it clean",
  created_at: "2026-10-18T00:00:00.000Z",
  assets: [],
};

const skill = {
  id: "skill-1",
  name: "Poster design",
  slug: "poster-design",
  description: "A useful design skill",
  author: "Loomic",
  version: "1.0.0",
  category: "design" as const,
  iconName: null,
  source: "user" as const,
  isFeatured: true,
  metadata: {},
  createdAt: "2026-10-18T00:00:00.000Z",
  updatedAt: "2026-10-18T00:00:00.000Z",
  installed: true,
  enabled: false,
};
const skillDetail = {
  ...skill,
  license: "MIT",
  skillContent: "# Poster\nDo useful work",
  createdBy: "user-1",
  files: [
    {
      id: "file-1",
      filePath: "scripts/poster.py",
      content: "print('ok')",
      mimeType: "text/x-python",
      createdAt: "2026-10-18T00:00:00.000Z",
      updatedAt: "2026-10-18T00:00:00.000Z",
    },
  ],
};
const marketplaceSkill = {
  packageName: "poster-skill",
  name: "Poster Skill",
  description: "Community poster tooling",
  author: "Community",
  version: "2.0.0",
  downloads: 12_500,
  keywords: ["poster", "design"],
  homepage: "https://example.com",
  repository: "https://github.com/example/poster",
  license: "MIT",
};

afterEach(cleanup);

describe("page and presentation coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    homeApi.fetchProjects.mockResolvedValue({
      projects: [
        {
          id: "project-1",
          name: "Poster",
          updatedAt: "2026-10-18T00:00:00.000Z",
          thumbnailUrl: null,
          primaryCanvas: { id: "canvas-1" },
        },
      ],
    });
    brandApi.fetchBrandKits.mockResolvedValue({ brandKits: [kitSummary] });
    brandApi.fetchBrandKit.mockResolvedValue(kitDetail);
    brandApi.createBrandKit.mockResolvedValue(kitDetail);
    brandApi.duplicateBrandKit.mockResolvedValue({ ...kitDetail, id: "kit-2" });
    brandApi.updateBrandKit.mockResolvedValue(kitDetail);
    brandApi.deleteBrandKit.mockResolvedValue(undefined);
    brandApi.createBrandKitAsset.mockResolvedValue({});
    brandApi.updateBrandKitAsset.mockResolvedValue({});
    brandApi.deleteBrandKitAsset.mockResolvedValue(undefined);
    brandApi.uploadBrandKitAsset.mockResolvedValue({});
  });

  it("covers Home page loading, prompt, example, discovery, and deletion actions", async () => {
    render(<HomePage />);
    expect(await screen.findByText("最近项目")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "submit prompt" }));
    fireEvent.click(screen.getByRole("button", { name: "choose example" }));
    fireEvent.click(screen.getByRole("button", { name: "choose case" }));
    fireEvent.click(screen.getByRole("button", { name: "confirm delete" }));
    fireEvent.click(screen.getByRole("button", { name: "cancel delete" }));
    expect(homeHooks.create).toHaveBeenCalled();
    expect(homeHooks.confirmDelete).toHaveBeenCalled();
    expect(homeHooks.cancelDelete).toHaveBeenCalled();
  });

  it("covers Brand Kit page load and all service handlers", async () => {
    render(<BrandKitPage />);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "update kit" }),
      ).toBeInTheDocument(),
    );
    for (const name of [
      "update kit",
      "duplicate kit",
      "add asset",
      "update asset",
      "delete asset",
      "upload asset",
      "delete kit",
      "new kit",
      "select kit",
      "delete sidebar kit",
    ]) {
      fireEvent.click(screen.getByRole("button", { name }));
    }
    expect(brandApi.updateBrandKit).toHaveBeenCalled();
    expect(brandApi.duplicateBrandKit).toHaveBeenCalled();
    expect(brandApi.createBrandKitAsset).toHaveBeenCalled();
    expect(brandApi.uploadBrandKitAsset).toHaveBeenCalled();
  });

  it("renders the landing surfaces and exercises navigation and typewriter", async () => {
    const scrollIntoView = vi.fn();
    document.querySelector = vi.fn(
      () => ({ scrollIntoView }) as unknown as Element,
    );
    render(
      <>
        <FloatingNav />
        <HeroSection />
        <FeatureShowcase />
        <ShowcaseGallery />
        <TypewriterText text="Hello" speed={0} />
      </>,
    );
    await waitFor(
      () => expect(screen.getByText("让创意，自由生长")).toBeInTheDocument(),
      { timeout: 2_000 },
    );
    expect(screen.getByText("创意无界")).toBeInTheDocument();
    expect(screen.getByText("设计，超越生成")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Toggle menu" }));
    const featureLink = screen.getAllByRole("link", { name: "功能" })[0];
    expect(featureLink).toBeDefined();
    if (featureLink) fireEvent.click(featureLink);
    expect(scrollIntoView).toHaveBeenCalled();
  });

  it("covers skill cards, details, import states, and marketplace actions", async () => {
    const onToggle = vi.fn();
    const onClick = vi.fn();
    const onInstall = vi.fn().mockResolvedValue(undefined);
    const onUninstall = vi.fn().mockResolvedValue(undefined);
    const onDelete = vi.fn().mockResolvedValue(undefined);
    render(
      <>
        <SkillCard
          skill={skill}
          onToggle={onToggle}
          onClick={onClick}
          onUninstall={onUninstall}
        />
        <SkillDetailDialog
          skill={skillDetail}
          open
          onOpenChange={vi.fn()}
          onInstall={onInstall}
          onUninstall={onUninstall}
          onDelete={onDelete}
        />
        <ImportPanel
          accessToken={() => "token"}
          onImported={vi.fn().mockResolvedValue(undefined)}
          onSwitchToInstalled={vi.fn()}
        />
        <MarketplaceSkillCard skill={marketplaceSkill} onClick={vi.fn()} />
        <MarketplaceDetailDialog
          skill={{
            ...marketplaceSkill,
            readme: "# Readme",
            versions: ["2.0.0"],
            tarballUrl: "https://example.com/a.tgz",
          }}
          open
          onOpenChange={vi.fn()}
          onInstall={vi.fn().mockResolvedValue(undefined)}
        />
      </>,
    );
    fireEvent.click(screen.getByRole("switch", { hidden: true }));
    const posterDesign = screen.getAllByText("Poster design")[0];
    expect(posterDesign).toBeDefined();
    if (posterDesign) fireEvent.click(posterDesign);
    fireEvent.click(screen.getByRole("button", { name: "卸载", hidden: true }));
    fireEvent.click(screen.getByRole("button", { name: "删除", hidden: true }));
    fireEvent.click(screen.getByRole("button", { name: "确认", hidden: true }));
    const importInput = screen.getByLabelText("技能 URL");
    fireEvent.change(importInput, { target: { value: "bad" } });
    fireEvent.click(screen.getByRole("button", { name: "导入", hidden: true }));
    fireEvent.change(importInput, {
      target: { value: "https://github.com/example/poster" },
    });
    homeApi.importSkillFromUrl.mockResolvedValue({
      skill: { name: "Imported" },
    });
    fireEvent.click(screen.getByRole("button", { name: "导入", hidden: true }));
    expect(onToggle).toHaveBeenCalledWith("skill-1", true);
    expect(onClick).toHaveBeenCalled();
  });
});
