import { describe, expect, it, vi } from "vitest";

import { CreditServiceError, createCreditService } from "./credit-service.js";

function createService(rpcResult: {
  data: unknown;
  error: { message: string } | null;
}) {
  const rpc = vi.fn().mockResolvedValue(rpcResult);
  const service = createCreditService({
    getAdminClient: () => ({ rpc }) as never,
  });
  return { service, rpc };
}

function createQueryClient(
  results: Array<{ data: unknown; error: { message: string } | null }>,
) {
  const maybeSingle = vi.fn();
  for (const result of results) maybeSingle.mockResolvedValueOnce(result);
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn(() => maybeSingle()),
    maybeSingle,
  };
  const admin = { from: vi.fn(() => query), rpc: vi.fn() };
  return { admin, query, maybeSingle };
}

describe("credit service", () => {
  it("deducts through the atomic RPC and maps insufficient balance", async () => {
    const { service, rpc } = createService({
      data: null,
      error: { message: "INSUFFICIENT_CREDITS: have 4, need 5" },
    });

    await expect(
      service.deductCredits("workspace-1", "user-1", 5, "job-1", "image"),
    ).rejects.toBeInstanceOf(CreditServiceError);
    await expect(
      service.deductCredits("workspace-1", "user-1", 5),
    ).rejects.toMatchObject({ code: "insufficient_credits", statusCode: 402 });
    expect(rpc).toHaveBeenCalledWith("deduct_credits", {
      p_workspace_id: "workspace-1",
      p_user_id: "user-1",
      p_amount: 5,
      p_job_id: "job-1",
      p_description: "image",
    });
  });

  it("returns the transaction ID from a successful deduction", async () => {
    const { service, rpc } = createService({ data: "tx-1", error: null });

    await expect(
      service.deductCredits("workspace-1", "user-1", 12),
    ).resolves.toBe("tx-1");
    expect(rpc).toHaveBeenCalledWith("deduct_credits", {
      p_workspace_id: "workspace-1",
      p_user_id: "user-1",
      p_amount: 12,
    });
  });

  it("refunds against the original job and surfaces RPC failures", async () => {
    const { service, rpc } = createService({
      data: null,
      error: { message: "database unavailable" },
    });

    await expect(
      service.refundCredits("workspace-1", "user-1", 8, "job-1", "failed"),
    ).rejects.toMatchObject({ code: "credit_refund_failed", statusCode: 500 });
    expect(rpc).toHaveBeenCalledWith("refund_credits", {
      p_workspace_id: "workspace-1",
      p_user_id: "user-1",
      p_amount: 8,
      p_job_id: "job-1",
      p_description: "failed",
    });
  });

  it("maps the balance, plan, and daily claim state together", async () => {
    const { admin } = createQueryClient([
      { data: { balance: 42 }, error: null },
      { data: { plan: "pro" }, error: null },
      { data: { id: "claim-1" }, error: null },
    ]);
    const service = createCreditService({
      getAdminClient: () => admin as never,
    });

    await expect(service.getBalance("workspace-1")).resolves.toEqual({
      balance: 42,
      plan: "pro",
      dailyClaimed: true,
    });
  });

  it("fails balance reads when either financial query fails", async () => {
    const { admin } = createQueryClient([
      { data: null, error: { message: "balance unavailable" } },
      { data: { plan: "free" }, error: null },
      { data: null, error: null },
    ]);
    const service = createCreditService({
      getAdminClient: () => admin as never,
    });

    await expect(service.getBalance("workspace-1")).rejects.toMatchObject({
      code: "credit_query_failed",
      statusCode: 500,
    });
  });

  it("claims free-plan daily credits and returns the refreshed balance", async () => {
    const { admin } = createQueryClient([
      { data: { plan: "free" }, error: null },
      { data: { balance: 125 }, error: null },
    ]);
    admin.rpc.mockResolvedValue({ data: true, error: null });
    const service = createCreditService({
      getAdminClient: () => admin as never,
    });

    await expect(service.claimDailyCredits("workspace-1")).resolves.toEqual({
      success: true,
      balance: 125,
    });
    expect(admin.rpc).toHaveBeenCalledWith("claim_daily_credits", {
      p_workspace_id: "workspace-1",
      p_amount: 50,
    });
  });

  it("skips plans without daily credits and already-claimed days", async () => {
    const paid = createQueryClient([
      { data: { plan: "starter" }, error: null },
    ]);
    const paidService = createCreditService({
      getAdminClient: () => paid.admin as never,
    });
    await expect(paidService.claimDailyCredits("workspace-1")).resolves.toEqual(
      { success: false },
    );
    expect(paid.admin.rpc).not.toHaveBeenCalled();

    const claimed = createQueryClient([
      { data: { plan: "free" }, error: null },
    ]);
    claimed.admin.rpc.mockResolvedValue({ data: false, error: null });
    const claimedService = createCreditService({
      getAdminClient: () => claimed.admin as never,
    });
    await expect(
      claimedService.claimDailyCredits("workspace-1"),
    ).resolves.toEqual({ success: false });
  });

  it("reads transactions with a bounded limit and maps subscription details", async () => {
    const { admin } = createQueryClient([
      { data: [{ id: "tx-1", amount: -5 }], error: null },
      {
        data: {
          plan: "ultra",
          billing_period: "yearly",
          stripe_customer_id: "customer-1",
          stripe_subscription_id: "subscription-1",
          current_period_start: "2026-01-01",
          current_period_end: "2027-01-01",
          canceled_at: null,
        },
        error: null,
      },
    ]);
    const service = createCreditService({
      getAdminClient: () => admin as never,
    });

    await expect(service.getTransactions("workspace-1", 1000)).resolves.toEqual(
      [{ id: "tx-1", amount: -5 }],
    );
    await expect(service.getSubscription("workspace-1")).resolves.toEqual({
      plan: "ultra",
      billingPeriod: "yearly",
      stripeCustomerId: "customer-1",
      stripeSubscriptionId: "subscription-1",
      currentPeriodStart: "2026-01-01",
      currentPeriodEnd: "2027-01-01",
      canceledAt: null,
    });
    expect(admin.from).toHaveBeenCalledTimes(2);
  });

  it("updates the plan through the atomic grant RPC", async () => {
    const { service, rpc } = createService({ data: null, error: null });
    await expect(
      service.updatePlan("workspace-1", "pro"),
    ).resolves.toBeUndefined();
    expect(rpc).toHaveBeenCalledWith(
      "grant_plan_credits",
      expect.objectContaining({ p_workspace_id: "workspace-1", p_plan: "pro" }),
    );
  });

  it("maps non-insufficient deduction errors", async () => {
    const { service } = createService({
      data: null,
      error: { message: "database unavailable" },
    });
    await expect(
      service.deductCredits("workspace-1", "user-1", 1),
    ).rejects.toMatchObject({ code: "credit_deduct_failed", statusCode: 500 });
  });
});
