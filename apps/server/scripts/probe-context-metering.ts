import { writeFile } from "node:fs/promises";
import { HumanMessage } from "@langchain/core/messages";
import { MemorySaver } from "@langchain/langgraph";
import { classifyModel } from "@loomic/shared";
import { bootstrap } from "global-agent";
import {
  type AgentMiddleware,
  createAgent,
  createMiddleware,
  tool,
} from "langchain";
import sharp from "sharp";
import { z } from "zod";
import { createContextMiddleware } from "../src/agent/compaction.js";
import { createStreamingChatModel } from "../src/agent/deep-agent.js";
import { adaptDeepAgentStream } from "../src/agent/stream-adapter.js";
import { loadServerEnv } from "../src/config/env.js";
import { resolveModelContext } from "../src/config/model-profiles.js";
import { createRuntimeProviderConfigStore } from "../src/config/runtime-provider-config.js";

// Synthetic content only; the report deliberately excludes endpoints, credentials and model text.
bootstrap();
const initial = loadServerEnv();
const store = createRuntimeProviderConfigStore(initial.dataRoot);
await store.reload();
const env = loadServerEnv({
  providerConnections: store.getActiveConnections(),
});
const scenarios = process.argv.includes("--scenarios");
const reports = await Promise.all(
  env.providerConnections.map(async (connection) => {
    const modelId = connection.models.find(
      (id) => classifyModel(id) === "chat",
    );
    if (!modelId) return null;
    const route = `${connection.providerId}/${connection.connectionId}:${modelId}`;
    const model = createStreamingChatModel(route, env);
    const resolved = resolveModelContext(route, env, model.profile);
    const systemPrompt =
      "这是合成上下文计量测试。按用户要求回复，不执行其他任务。";
    const agent = createAgent({
      model,
      systemPrompt,
      checkpointer: new MemorySaver(),
      middleware: [createContextMiddleware({ model, resolved })],
    });
    const samples: Array<Record<string, unknown>> = [];
    let failures = 0;
    const cases = scenarios
      ? ["baseline", "image-512", "image-1024", "tool", "streaming"]
      : Array.from({ length: 20 }, () => "text");
    let imageUnsupported = false;
    for (const [i, scenario] of cases.entries()) {
      if (scenario.startsWith("image-") && imageUnsupported) {
        samples.push({ index: i, scenario, skipped: "previous_image_failed" });
        continue;
      }
      let beforeTokens: number | undefined;
      let categoryTokens: number | undefined;
      let source: string | undefined;
      const signal = AbortSignal.timeout(60_000);
      try {
        const input =
          scenario === "tool"
            ? "必须调用 probe_echo 工具一次，参数 value 为 OK，之后只回复 OK。"
            : scenario === "streaming"
              ? "请输出从1到100的数字，以逗号分隔，不要省略，不要解释。"
              : scenarios
                ? "只回复 OK。"
                : i === 0
                  ? `合成测试资料：\n${"项目目标是构建可恢复的会话上下文，已完成设计，下一步验证。\n".repeat(60)}`
                  : `合成验证 ${i}：只回复 OK。`;
        const size = Number(scenario.slice("image-".length));
        const image = scenario.startsWith("image-")
          ? await sharp({
              create: {
                width: size,
                height: size,
                channels: 3,
                background: "#4488cc",
              },
            })
              .png()
              .toBuffer()
          : undefined;
        const scenarioAgent = scenarios
          ? createAgent({
              model,
              systemPrompt,
              tools:
                scenario === "tool"
                  ? [
                      tool(({ value }: { value: string }) => value, {
                        name: "probe_echo",
                        description: "合成测试工具，只返回输入。",
                        schema: z.object({ value: z.string() }),
                      }),
                    ]
                  : [],
              middleware: [
                ...(image
                  ? [
                      createMiddleware({
                        name: "probeTemporaryImage",
                        wrapModelCall: (request, handler) =>
                          handler({
                            ...request,
                            messages: [
                              ...request.messages,
                              new HumanMessage({
                                content: [
                                  {
                                    type: "image_url",
                                    image_url: `data:image/png;base64,${image.toString("base64")}`,
                                  },
                                ],
                                additional_kwargs: {
                                  loomic_request_only: true,
                                },
                              }),
                            ],
                          }),
                      }),
                    ]
                  : []),
                createContextMiddleware({ model, resolved }),
              ] as AgentMiddleware[],
            })
          : agent;
        const stream = scenarioAgent.streamEvents(
          { messages: [new HumanMessage(input)] },
          {
            configurable: { thread_id: `probe-${connection.connectionId}` },
            signal,
            version: "v2",
          },
        );
        for await (const event of adaptDeepAgentStream({
          conversationId: "probe",
          sessionId: "probe",
          runId: `probe-${i}`,
          signal,
          stream,
        })) {
          if (event.type === "context.updated" && beforeTokens === undefined) {
            beforeTokens = event.status.tokens;
            categoryTokens = event.status.breakdown?.total;
            source = event.status.source;
          }
          if (event.type === "run.completed") {
            samples.push({
              index: i,
              scenario,
              success: true,
              beforeTokens,
              categoryTokens,
              source,
              usage: event.usage,
              performance: event.performance,
            });
            failures = 0;
          } else if (
            event.type === "run.failed" ||
            event.type === "run.canceled"
          ) {
            samples.push({
              index: i,
              scenario,
              success: false,
              code: event.type === "run.failed" ? event.error.code : "timeout",
            });
            failures++;
            if (image) imageUnsupported = true;
          }
        }
      } catch {
        samples.push({
          index: i,
          scenario,
          success: false,
          code: "request_failed",
        });
        if (scenario.startsWith("image-")) imageUnsupported = true;
        failures++;
      }
      if (failures >= 3) break;
    }
    return { route, samples };
  }),
);
const output =
  process.argv.slice(2).find((arg) => !arg.startsWith("--")) ??
  (scenarios
    ? "/tmp/loomic-context-metering-scenarios.json"
    : "/tmp/loomic-context-metering-probe.json");
for (const report of reports) {
  for (const sample of report?.samples ?? []) {
    if (sample.success && !sample.performance)
      throw new Error("Successful probes must include performance samples");
  }
}
await writeFile(
  output,
  JSON.stringify(
    { recordedAt: new Date().toISOString(), reports: reports.filter(Boolean) },
    null,
    2,
  ),
  { mode: 0o600 },
);
console.log(
  JSON.stringify({ output, connections: reports.filter(Boolean).length }),
);
