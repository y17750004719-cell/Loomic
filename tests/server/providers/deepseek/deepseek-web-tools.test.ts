import { afterEach, describe, expect, it, vi } from "vitest";

import { createWebFetchTool } from "../../../../apps/server/src/providers/deepseek/deepseek-web-fetch.js";
import { createWebSearchTool } from "../../../../apps/server/src/providers/deepseek/deepseek-web-search.js";

describe("DeepSeek web tools", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sorts search results by rerank score and omits page content", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json({
        results: [
          {
            rerank_score: 1.2,
            title: "Lower rank",
            url: "https://example.com/low",
            summary: "Lower result",
            site_name: null,
            site_icon: null,
            date: null,
          },
          {
            rerank_score: 2.8,
            title: "Higher rank",
            url: "https://example.com/high",
            summary: "Higher result",
            site_icon: "https://example.com/icon.png",
            authority: 3,
            site_name: "Example",
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchImpl);

    const tool = createWebSearchTool("test-secret");
    const result = await tool.invoke({ query: "current facts" });

    expect(result.results.map((item) => item.title)).toEqual([
      "Higher rank",
      "Lower rank",
    ]);
    expect(result.results[0]?.site_icon).toBe("https://example.com/icon.png");
    expect(result.results[1]?.site_name).toBe("example.com");
    expect(result.results[1]).not.toHaveProperty("site_icon");
    expect(result.results[1]).not.toHaveProperty("date");
    expect(result.result_count).toBe(2);
    expect(
      JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body)),
    ).toMatchObject({ query: "current facts", count: 10, need_content: false });
  });

  it("limits fetched Markdown content while reporting the original length", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () =>
        Response.json({ title: "Long page", content: "x".repeat(50_010) }),
      ),
    );

    const tool = createWebFetchTool("test-secret");
    const result = await tool.invoke({ url: "https://example.com/page" });

    expect(result.content_length).toBe(50_010);
    expect(result.content).toContain("[Content truncated due to length limit]");
    expect(result.content).toHaveLength(50_000);
  });
});
