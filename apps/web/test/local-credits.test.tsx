import "@testing-library/jest-dom/vitest";

import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CreditBalance } from "@/components/credits/credit-balance";
import { CreditHeaderButton } from "@/components/credits/credit-header-button";
import { useCredits } from "@/hooks/use-credits";

const { fetchProviderBalance } = vi.hoisted(() => ({
  fetchProviderBalance: vi.fn(),
}));

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ session: { access_token: "local" }, user: null }),
}));
vi.mock("@/lib/credits-api", () => ({
  fetchProviderBalance,
}));

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_LOOMIC_AUTH_MODE", "local");
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("local Provider balance", () => {
  it("preserves the Provider balance and clears it on a failed refresh", async () => {
    fetchProviderBalance.mockResolvedValue({
      provider: "change2pro",
      balance: 12.3456,
    });
    const { result } = renderHook(() => useCredits());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.balance).toBe(12.3456);

    fetchProviderBalance.mockRejectedValue(new Error("Provider unavailable"));
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.balance).toBeNull();
    expect(result.current.error).toBe("Provider unavailable");
  });

  for (const Component of [CreditBalance, CreditHeaderButton]) {
    it.each(["missing", "failed"])(
      `${Component.name} shows an unavailable balance on %s responses without commercial controls`,
      async (response) => {
        if (response === "failed") {
          fetchProviderBalance.mockRejectedValue(
            new Error("Provider unavailable"),
          );
        } else {
          fetchProviderBalance.mockResolvedValue({
            provider: "change2pro",
            balance: null,
          });
        }
        render(<Component />);
        const button = await screen.findByRole("button", {
          name: "change2pro 余额",
        });
        await waitFor(() => expect(button).toHaveTextContent("--"));
        fireEvent.click(button);
        expect(screen.getByText("暂不可用")).toBeInTheDocument();
        expect(
          screen.queryByText(
            /Claim Daily Credits|Daily credits claimed|Usage Details|Upgrade Plan|升级|\/day|\/mo/,
          ),
        ).not.toBeInTheDocument();
        expect(
          screen.getByRole("link", { name: "前往 change2pro 充值" }),
        ).toHaveAttribute("href", "https://change2pro.com");
      },
    );
  }

  it("keeps an actual zero distinct from a missing balance", async () => {
    fetchProviderBalance.mockResolvedValue({
      provider: "change2pro",
      balance: 0,
    });
    render(<CreditHeaderButton />);
    const button = await screen.findByRole("button", {
      name: "change2pro 余额",
    });
    await waitFor(() => expect(button).toHaveTextContent("0"));
    fireEvent.click(button);
    expect(screen.queryByText("暂不可用")).not.toBeInTheDocument();
  });

  it("uses Provider balance regardless of the authentication mode", async () => {
    vi.stubEnv("NEXT_PUBLIC_LOOMIC_AUTH_MODE", "supabase");
    fetchProviderBalance.mockResolvedValue({
      provider: "change2pro",
      balance: 50,
    });
    const { result } = renderHook(() => useCredits());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.balance).toBe(50);
    expect(fetchProviderBalance).toHaveBeenCalledWith("local");
  });
});
