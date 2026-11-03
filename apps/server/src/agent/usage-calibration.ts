import { structuredLogger } from "../utils/structured-logger.js";

export function recordEstimateDeviation(
  route: string,
  estimated: number,
  actual: number,
) {
  const deviationPercent =
    estimated > 0
      ? Math.round(((actual - estimated) / estimated) * 10000) / 100
      : 0;
  structuredLogger.info("context.estimation.deviation", {
    route,
    estimated,
    actual,
    deviationPercent,
  });
  return deviationPercent;
}
