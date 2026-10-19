import type { ServerEnv } from "../../config/env.js";

export class Change2ProBalanceError extends Error {
  readonly statusCode = 502;

  constructor(message: string) {
    super(message);
    this.name = "Change2ProBalanceError";
  }
}

export type Change2ProBalanceService = {
  getBalance(): Promise<number | null>;
};

/** Reads provider credits without coupling local mode to Loomic's credit tables. */
export function createChange2ProBalanceService(
  env: Pick<ServerEnv, "providerConnections" | "change2proBalanceUrl">,
): Change2ProBalanceService {
  const connection = env.providerConnections.find(
    (item) => item.providerId === "change2pro" && item.apiKey,
  );
  const url =
    env.change2proBalanceUrl ??
    (connection ? new URL("/v1/balance", connection.baseUrl).toString() : null);

  return {
    async getBalance() {
      if (!connection?.apiKey || !url) return null;
      const response = await fetch(url, {
        signal: AbortSignal.timeout(10_000),
        headers: {
          Authorization: `Bearer ${connection.apiKey}`,
          "X-API-Key": connection.apiKey,
        },
      });
      if (!response.ok) {
        throw new Change2ProBalanceError(
          `change2pro balance request failed (${response.status})`,
        );
      }
      const body = (await response.json()) as unknown;
      const balance = findBalance(body);
      if (balance === null) {
        throw new Change2ProBalanceError("change2pro returned no balance");
      }
      return balance;
    },
  };
}

function findBalance(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  for (const key of ["balance", "credits", "credit", "remaining", "data"]) {
    const result = findBalance(record[key]);
    if (result !== null) return result;
  }
  return null;
}
