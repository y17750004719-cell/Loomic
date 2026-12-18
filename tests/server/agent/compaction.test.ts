import {
  AIMessage,
  AIMessageChunk,
  type BaseMessage,
  HumanMessage,
} from "@langchain/core/messages";
import { ChatGenerationChunk } from "@langchain/core/outputs";
import { FakeListChatModel } from "@langchain/core/utils/testing";
import { MemorySaver } from "@langchain/langgraph";
import { type BackendFactory, StateBackend } from "deepagents";
import { afterEach, expect, it, vi } from "vitest";
import { createLoomicDeepAgent } from "../../../apps/server/src/agent/deep-agent.js";
import { adaptDeepAgentStream } from "../../../apps/server/src/agent/stream-adapter.js";
import { loadServerEnv } from "../../../apps/server/src/config/env.js";

class RecordingModel extends FakeListChatModel {
  inputs: BaseMessage[][] = [];
  failSummary = false;
  override bindTools() {
    return this;
  }
  override async _generate(messages: BaseMessage[]) {
    this.inputs.push(messages);
    const isSummary = String(messages[0]?.content).startsWith("请总结");
    if (isSummary && this.failSummary)
      throw new Error("Summary provider unavailable");
    const text = isSummary
      ? "用户要求红色海报，job-123 仍在生成中。"
      : "继续处理。";
    return { generations: [{ message: new AIMessage(text), text }] };
  }
  override async *_streamResponseChunks(messages: BaseMessage[]) {
    const result = await this._generate(messages);
    const text = result.generations[0]?.text ?? "";
    yield new ChatGenerationChunk({
      message: new AIMessageChunk({
        content: text,
        tool_calls: result.generations[0]?.message.tool_calls ?? [],
      }),
      text,
    });
  }
}

afterEach(() => vi.unstubAllEnvs());

function setup() {
  vi.stubEnv("LOOMIC_USER_CONTEXT_LIMIT", "36000");
  vi.stubEnv("LOOMIC_FALLBACK_BUFFER", "1000");
  vi.stubEnv("LOOMIC_RETAINED_MESSAGE_BUDGET", "2000");
  vi.stubEnv("LOOMIC_MAX_RETAINED_AGENT_TOKENS", "1000");
  const model = new RecordingModel({ responses: ["unused"] });
  const checkpointer = new MemorySaver();
  const env = loadServerEnv({}, {});
  const factory: BackendFactory = (runtime) => new StateBackend(runtime);
  const agentOptions = { model, env, checkpointer, backendResult: { factory } };
  const config = {
    configurable: { thread_id: "compaction-thread" },
    version: "v2" as const,
  };
  return { model, checkpointer, agentOptions, config };
}

it("compacts through the real graph, persists its cursor and keeps summaries out of the answer stream", async () => {
  const f = setup();
  const agent = createLoomicDeepAgent(f.agentOptions);
  const old = new HumanMessage({
    id: "old",
    content: "old goal and decisions ".repeat(18000),
  });
  const events = [];
  for await (const event of adaptDeepAgentStream({
    runId: "run",
    sessionId: "session",
    conversationId: "conversation",
    stream: agent.streamEvents(
      { messages: [old, new AIMessage("working"), new HumanMessage("继续")] },
      f.config,
    ),
  }))
    events.push(event);
  expect(
    events.filter((event) => event.type === "context.compacted"),
  ).toHaveLength(1);
  expect(events.at(-1)?.type).toBe("run.completed");
  expect(
    JSON.stringify(events.filter((event) => event.type === "message.delta")),
  ).not.toContain("job-123");
  expect(JSON.stringify(f.model.inputs.at(-1))).toContain("job-123");
  const tuple = await f.checkpointer.getTuple(f.config);
  expect(tuple?.checkpoint.channel_values._summarizationEvent).toMatchObject({
    cutoffIndex: 1,
  });
  expect(JSON.stringify(tuple?.checkpoint.channel_values.messages)).toContain(
    old.content,
  );
  agent.dispose?.();
  // A new agent instance must reuse the persisted summary instead of re-summarizing old messages.
  const restarted = createLoomicDeepAgent(f.agentOptions);
  const calls = f.model.inputs.length;
  for await (const _event of restarted.streamEvents(
    { messages: [new HumanMessage("再继续")] },
    f.config,
  )) {
  }
  expect(f.model.inputs.length).toBe(calls + 1);
  expect(JSON.stringify(f.model.inputs.at(-1))).not.toContain(
    "old goal and decisions old goal",
  );
  restarted.dispose?.();
});

it("keeps history intact when summary generation fails", async () => {
  const f = setup();
  f.model.failSummary = true;
  const agent = createLoomicDeepAgent(f.agentOptions);
  await expect(
    (async () => {
      for await (const _event of agent.streamEvents(
        {
          messages: [
            new HumanMessage("old goal ".repeat(25000)),
            new HumanMessage("continue"),
          ],
        },
        f.config,
      )) {
      }
    })(),
  ).rejects.toThrow("历史整理失败");
  expect(
    f.model.inputs.every((messages) =>
      String(messages[0]?.content).startsWith("请总结"),
    ),
  ).toBe(true);
  const tuple = await f.checkpointer.getTuple(f.config);
  expect(tuple?.checkpoint.channel_values._summarizationEvent).toBeUndefined();
  expect(JSON.stringify(tuple?.checkpoint.channel_values.messages)).toContain(
    "old goal old goal",
  );
  agent.dispose?.();
});

it("runs delegated work without publishing subagent context into the parent stream", async () => {
  class DelegatingModel extends RecordingModel {
    override async _generate(messages: BaseMessage[]) {
      const result = await super._generate(messages);
      if (this.inputs.length !== 1) return result;
      return {
        generations: [
          {
            message: new AIMessage({
              content: "",
              tool_calls: [
                {
                  id: "delegate-1",
                  name: "task",
                  args: {
                    description: "Read the project",
                    subagent_type: "general-purpose",
                  },
                },
              ],
            }),
            text: "",
          },
        ],
      };
    }
  }
  const f = setup();
  const model = new DelegatingModel({ responses: [] });
  const agent = createLoomicDeepAgent({ ...f.agentOptions, model });
  try {
    const events = [];
    for await (const event of adaptDeepAgentStream({
      runId: "run",
      sessionId: "session",
      conversationId: "conversation",
      stream: agent.streamEvents(
        { messages: [new HumanMessage("Delegate project analysis")] },
        f.config,
      ),
    }))
      events.push(event);
    expect(model.inputs).toHaveLength(3);
    expect(JSON.stringify(model.inputs[1])).toContain("Read the project");
    expect(JSON.stringify(model.inputs[2])).toContain("继续处理。");
    // Only the parent's two calls publish input/output snapshots.
    expect(
      events.filter((event) => event.type === "context.updated"),
    ).toHaveLength(4);
    expect(events.at(-1)?.type).toBe("run.completed");
    expect(events.at(-1)).toMatchObject({
      performance: {
        requestCount: 3,
        requests: [{ kind: "main" }, { kind: "subagent" }, { kind: "main" }],
      },
    });
  } finally {
    agent.dispose?.();
  }
});
