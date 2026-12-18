import "@testing-library/jest-dom/vitest";
import { PluginsSection } from "@/components/plugins-section";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { fetchAddonSettings, updateAddonSettings } = vi.hoisted(() => ({
  fetchAddonSettings: vi.fn(),
  updateAddonSettings: vi.fn(),
}));
vi.mock("@/lib/provider-settings-api", () => ({
  fetchAddonSettings,
  updateAddonSettings,
}));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ session: { access_token: "local-token" } }),
}));
const addon = {
  id: "zhenzhen",
  displayName: "ZHENZHEN",
  version: "0.0.0",
  apiVersion: 1,
  extensions: ["provider"],
  enabled: true,
};
afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  fetchAddonSettings.mockResolvedValue({ addons: [addon] });
});

describe("PluginsSection", () => {
  it("loads enabled plugins and saves disable and enable with keyboard support", async () => {
    const user = userEvent.setup();
    updateAddonSettings.mockImplementation(async (_token, _id, enabled) => ({
      addons: [{ ...addon, enabled }],
    }));
    render(<PluginsSection />);
    expect(screen.getByText("Loading plugins...")).toBeInTheDocument();
    const toggle = await screen.findByRole("switch", {
      name: "Enable ZHENZHEN",
    });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    expect(updateAddonSettings).toHaveBeenLastCalledWith(
      "local-token",
      "zhenzhen",
      false,
    );
    expect(toggle).not.toBeChecked();
    expect(screen.getByText("ZHENZHEN disabled.")).toBeInTheDocument();
    toggle.focus();
    await user.keyboard(" ");
    expect(updateAddonSettings).toHaveBeenLastCalledWith(
      "local-token",
      "zhenzhen",
      true,
    );
    expect(toggle).toBeChecked();
  });
  it("keeps the saved switch state when saving fails", async () => {
    const user = userEvent.setup();
    updateAddonSettings.mockRejectedValue(new Error("Unable to save"));
    render(<PluginsSection />);
    const toggle = await screen.findByRole("switch");
    await user.click(toggle);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Unable to save",
    );
    expect(toggle).toBeChecked();
    expect(toggle).toBeEnabled();
  });
  it("loads a saved disabled state and prevents repeated clicks during saving", async () => {
    const user = userEvent.setup();
    fetchAddonSettings.mockResolvedValue({
      addons: [{ ...addon, enabled: false }],
    });
    updateAddonSettings.mockReturnValue(new Promise(() => {}));
    render(<PluginsSection />);
    const toggle = await screen.findByRole("switch");
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    expect(toggle).toBeDisabled();
    await user.click(toggle);
    expect(updateAddonSettings).toHaveBeenCalledOnce();
    expect(screen.getByText("Saving plugin settings...")).toBeInTheDocument();
  });
  it("allows retrying a failed load", async () => {
    const user = userEvent.setup();
    fetchAddonSettings.mockRejectedValueOnce(new Error("Unable to load"));
    render(<PluginsSection />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Unable to load",
    );
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("switch")).toBeChecked();
  });
  it("shows an empty installed list", async () => {
    fetchAddonSettings.mockResolvedValue({ addons: [] });
    render(<PluginsSection />);
    expect(
      await screen.findByText("No plugins installed."),
    ).toBeInTheDocument();
  });
});
