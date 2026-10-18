import { performance } from "node:perf_hooks";

import { createCanvasService } from "../src/features/canvas/canvas-service.js";

const user = {
  id: "user-1",
  email: "benchmark@example.test",
  accessToken: "token",
  userMetadata: {},
};
const canvasId = "benchmark-canvas";
const workspaceId = "benchmark-workspace";
const content = {
  elements: [
    {
      id: "element-1",
      type: "image",
      fileId: "image-1",
      customData: { title: "Recovered" },
    },
  ],
  appState: {},
  files: {},
};

function query<T>(value: T | (() => T | Promise<T>)) {
  const get = async () =>
    typeof value === "function"
      ? await (value as () => T | Promise<T>)()
      : value;
  const chain: Record<string, unknown> = {};
  for (const method of ["select", "eq", "order", "limit", "update"])
    chain[method] = () => chain;
  chain.single = get;
  chain.maybeSingle = get;
  // biome-ignore lint/suspicious/noThenProperty: Supabase queries are PromiseLike.
  chain.then = (
    resolve: (value: T) => unknown,
    reject?: (error: unknown) => unknown,
  ) => get().then(resolve, reject);
  return chain;
}

function createBenchmarkClient(delayMs: number, currentCanvasId: string) {
  const jobs = [
    {
      id: "job-1",
      created_at: "2026-10-18T00:00:00.000Z",
      payload: { title: "Recovered" },
      result: {
        object_path: `${workspaceId}/generated/recovered.png`,
        mime_type: "image/png",
      },
    },
  ];
  return {
    from(table: string) {
      if (table === "canvases") {
        return query({
          data: {
            id: currentCanvasId,
            name: "Benchmark",
            project_id: "project-1",
            content,
            version: 1,
            files_recovered: false,
            recovered_files: {},
          },
          error: null,
        });
      }
      if (table === "projects")
        return query({ data: { workspace_id: workspaceId }, error: null });
      if (table === "background_jobs") {
        return query(async () => {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          return { data: jobs, error: null };
        });
      }
      return query({ data: null, error: null });
    },
    storage: {
      from() {
        return {
          list: async () => ({ data: [], error: null }),
          createSignedUrl: async () => ({
            data: { signedUrl: "https://signed.example/recovered.png" },
            error: null,
          }),
        };
      },
    },
  };
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

const iterations = Number(process.env.LOOMIC_CANVAS_BENCHMARK_ITERATIONS ?? 5);
const delayMs = Number(process.env.LOOMIC_CANVAS_BENCHMARK_DB_DELAY_MS ?? 5);
const uncached: number[] = [];
const cached: number[] = [];

for (let i = 0; i < iterations; i += 1) {
  const currentCanvasId = `${canvasId}-${i}`;
  const client = createBenchmarkClient(delayMs, currentCanvasId);
  const service = createCanvasService({
    createUserClient: () => client as never,
  });
  let start = performance.now();
  await service.getCanvas(user, currentCanvasId);
  uncached.push(performance.now() - start);
  start = performance.now();
  await service.getCanvas(user, currentCanvasId);
  cached.push(performance.now() - start);
}

const result = {
  iterations,
  simulatedDatabaseDelayMs: delayMs,
  uncachedMedianMs: median(uncached),
  cachedMedianMs: median(cached),
  improvementPercent: Number(
    (((median(uncached) - median(cached)) / median(uncached)) * 100).toFixed(2),
  ),
};
console.log(JSON.stringify(result));

if (result.cachedMedianMs >= result.uncachedMedianMs) {
  throw new Error("Canvas recovery cache did not improve wall-clock latency");
}
