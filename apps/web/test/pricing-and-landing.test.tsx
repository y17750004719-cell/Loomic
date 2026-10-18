import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ session: null }),
}));
vi.mock("@/hooks/use-subscription", () => ({
  useSubscription: () => ({ subscription: null }),
}));

vi.stubGlobal(
  "IntersectionObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

import { PricingComparison } from "@/app/pricing/components/pricing-comparison";
import { PricingFAQ } from "@/app/pricing/components/pricing-faq";
import { PricingToggle } from "@/app/pricing/components/pricing-toggle";
import PricingPage from "@/app/pricing/page";
import { FinalCTA } from "@/components/landing/final-cta";
import { HowItWorks } from "@/components/landing/how-it-works";
import { LandingFooter } from "@/components/landing/landing-footer";
import { PricingPreview } from "@/components/landing/pricing-preview";
import { TrustBar } from "@/components/landing/trust-bar";

describe("pricing and landing presentation surfaces", () => {
  afterEach(cleanup);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the complete pricing page and changes billing period", () => {
    render(<PricingPage />);
    expect(screen.getByText("为每一位创作者而定价")).toBeInTheDocument();
    expect(screen.getAllByText("Pro")).not.toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "月付" }));
    expect(screen.getByText("月付")).toBeInTheDocument();
  });

  it("opens and closes pricing FAQ and comparison details", () => {
    const { rerender } = render(<PricingFAQ />);
    const question = screen.getAllByRole("button")[0];
    if (!question) throw new Error("FAQ question not rendered");
    fireEvent.click(question);
    expect(screen.getAllByText("积分是如何计算的？")).not.toHaveLength(0);
    fireEvent.click(question);

    rerender(<PricingComparison />);
    const more = screen.getAllByRole("button", { name: /展开全部功能/ })[0];
    if (!more) throw new Error("comparison toggle not rendered");
    fireEvent.click(more);
    expect(screen.getByText("API 接入")).toBeInTheDocument();
  });

  it("renders the public landing sections with their core copy", () => {
    render(
      <>
        <HowItWorks />
        <TrustBar />
        <PricingPreview />
        <FinalCTA />
        <LandingFooter />
        <PricingToggle value="yearly" onChange={vi.fn()} />
      </>,
    );
    expect(screen.getByText("三步开始创作")).toBeInTheDocument();
    expect(screen.getByText("服务可用性")).toBeInTheDocument();
    expect(screen.getByText("专业版")).toBeInTheDocument();
    expect(
      screen.getByText("准备好让 AI 改变你的设计流程了吗？"),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Loomic")).not.toHaveLength(0);
  });
});
