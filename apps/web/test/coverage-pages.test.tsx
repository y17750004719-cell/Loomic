// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  createSkill: vi.fn(),
  deleteSkill: vi.fn(),
  fetchSkillDetail: vi.fn(),
  fetchSkills: vi.fn(),
  fetchWorkspaceSkills: vi.fn(),
  installSkill: vi.fn(),
  toggleSkill: vi.fn(),
  uninstallSkill: vi.fn(),
}));

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({
    session: { access_token: "token" },
  }),
}));

vi.mock("@/lib/server-api", () => ({
  ApiAuthError: class ApiAuthError extends Error {},
  ...api,
}));

vi.mock("@/components/skeletons/skills-skeleton", () => ({
  SkillsSkeleton: () => <div>loading skills</div>,
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
}));

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuTrigger: ({ render }: { render: React.ReactElement }) => render,
  DropdownMenuCheckboxItem: ({
    children,
    checked,
    onClick,
  }: {
    children: React.ReactNode;
    checked?: boolean;
    onClick?: () => void;
  }) => (
    <button type="button" aria-pressed={checked} onClick={onClick}>
      {children}
    </button>
  ),
}));

vi.mock("@/components/skills/create-skill-dialog", () => ({
  CreateSkillDialog: ({
    open,
    onSubmit,
  }: {
    open: boolean;
    onSubmit: (data: {
      name: string;
      description: string;
      category: "custom";
      skillContent: string;
    }) => void;
  }) =>
    open ? (
      <button
        type="button"
        onClick={() =>
          onSubmit({
            category: "custom",
            description: "Created",
            name: "Created skill",
            skillContent: "Do work",
          })
        }
      >
        submit skill
      </button>
    ) : null,
}));

vi.mock("@/components/skills/import-panel", () => ({
  ImportPanel: ({
    onImported,
    onSwitchToInstalled,
  }: {
    onImported: () => void;
    onSwitchToInstalled: () => void;
  }) => (
    <div>
      <button type="button" onClick={onImported}>
        import skill
      </button>
      <button type="button" onClick={onSwitchToInstalled}>
        installed tab
      </button>
    </div>
  ),
}));

vi.mock("@/components/skills/marketplace-panel", () => ({
  MarketplacePanel: ({ onInstalled }: { onInstalled: () => void }) => (
    <button type="button" onClick={onInstalled}>
      install marketplace skill
    </button>
  ),
}));

vi.mock("@/components/skills/skill-card", () => ({
  SkillCard: ({
    skill,
    onClick,
    onToggle,
    onUninstall,
  }: {
    skill: { id: string; name: string; enabled?: boolean };
    onClick: (skill: { id: string; name: string; enabled?: boolean }) => void;
    onToggle: (id: string, enabled: boolean) => void;
    onUninstall: (id: string) => void;
  }) => (
    <article>
      <span>{skill.name}</span>
      <button type="button" onClick={() => onClick(skill)}>
        details
      </button>
      <button type="button" onClick={() => onToggle(skill.id, !skill.enabled)}>
        toggle
      </button>
      <button type="button" onClick={() => onUninstall(skill.id)}>
        uninstall
      </button>
    </article>
  ),
}));

vi.mock("@/components/skills/skill-detail-dialog", () => ({
  SkillDetailDialog: ({
    skill,
    open,
    onInstall,
    onDelete,
  }: {
    skill: { id: string } | null;
    open: boolean;
    onInstall: (id: string) => void;
    onDelete: (id: string) => void;
  }) =>
    open && skill ? (
      <div>
        <button type="button" onClick={() => onInstall(skill.id)}>
          install detail
        </button>
        <button type="button" onClick={() => onDelete(skill.id)}>
          delete detail
        </button>
      </div>
    ) : null,
}));

import SkillsPage from "../src/app/(workspace)/skills/page";

const skill = {
  category: "design" as const,
  description: "A useful design skill",
  enabled: false,
  id: "skill-1",
  installed: false,
  name: "Poster design",
  source: "system" as const,
};

afterEach(cleanup);

describe("Skills page coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.fetchSkills.mockResolvedValue({ skills: [skill] });
    api.fetchWorkspaceSkills.mockResolvedValue({
      skills: [
        { ...skill, enabled: true, installed: true, installedAt: "2026-10-18" },
      ],
    });
    api.fetchSkillDetail.mockResolvedValue({
      skill: { ...skill, license: "MIT", skillContent: "Do it" },
    });
    api.installSkill.mockResolvedValue(undefined);
    api.uninstallSkill.mockResolvedValue(undefined);
    api.toggleSkill.mockResolvedValue(undefined);
    api.createSkill.mockResolvedValue(undefined);
    api.deleteSkill.mockResolvedValue(undefined);
  });

  it("loads, filters, switches tabs, and exercises skill actions", async () => {
    const user = userEvent.setup();
    render(<SkillsPage />);

    expect(await screen.findByText("Poster design")).toBeInTheDocument();
    await user.type(screen.getByLabelText("搜索技能"), "poster");
    await user.click(screen.getByRole("button", { name: "官方" }));
    await user.click(screen.getByRole("button", { name: "details" }));
    await waitFor(() =>
      expect(api.fetchSkillDetail).toHaveBeenCalledWith("token", "skill-1"),
    );
    await user.click(screen.getByRole("button", { name: "install detail" }));
    await user.click(screen.getByRole("button", { name: "delete detail" }));
    await user.click(screen.getByRole("button", { name: "toggle" }));
    await user.click(screen.getByRole("button", { name: "uninstall" }));

    await user.click(screen.getByRole("button", { name: "市场" }));
    await user.click(
      screen.getByRole("button", { name: "install marketplace skill" }),
    );
    await user.click(screen.getByRole("button", { name: "导入" }));
    await user.click(screen.getByRole("button", { name: "import skill" }));
    await user.click(screen.getByRole("button", { name: "installed tab" }));
    await user.click(screen.getByRole("button", { name: "添加" }));
    await user.click(screen.getByRole("button", { name: "submit skill" }));

    expect(api.installSkill).toHaveBeenCalledWith("token", "skill-1");
    expect(api.uninstallSkill).toHaveBeenCalledWith("token", "skill-1");
    expect(api.toggleSkill).toHaveBeenCalledWith("token", "skill-1", false);
    expect(api.deleteSkill).toHaveBeenCalledWith("token", "skill-1");
    expect(api.createSkill).toHaveBeenCalledWith(
      "token",
      expect.objectContaining({ name: "Created skill" }),
    );
  });

  it("renders the loading branch when no session token exists", async () => {
    const auth = await import("@/lib/auth-context");
    vi.spyOn(auth, "useAuth").mockReturnValue({ session: null } as never);
    render(<SkillsPage />);
    expect(screen.getByText("loading skills")).toBeInTheDocument();
  });
});
