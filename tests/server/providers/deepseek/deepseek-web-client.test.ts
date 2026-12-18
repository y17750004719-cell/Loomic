import { afterEach, describe, expect, it, vi } from "vitest";

import { structuredLogger } from "../../../../apps/server/src/utils/structured-logger.js";

import {
  callFetchAPI,
  callSearchAPI,
} from "../../../../apps/server/src/providers/deepseek/deepseek-web-client.js";

describe("DeepSeek web API client", () => {
  afterEach(() => vi.restoreAllMocks());

  it("posts a search request with the server-side key and validates results", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json({
        results: [
          {
            rerank_score: 2.4,
            title: "Example",
            url: "https://example.com/page",
            snippet: "Snippet",
            summary: "Summary",
            site_name: "Example",
            authority: 3,
          },
        ],
      }),
    );

    const result = await callSearchAPI(
      "test-secret",
      { query: "DeepSeek", count: 4, need_content: false },
      fetchImpl,
    );

    expect(result.data?.results[0]?.title).toBe("Example");
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("https://api.deepseek.com/v1/tools/search");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("authorization")).toBe(
      "Bearer test-secret",
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      query: "DeepSeek",
      count: 4,
      need_content: false,
    });
  });

  it.each(["site_name", "site_icon", "date"])(
    "accepts a null %s in a successful search response",
    async (field) => {
      const result = {
        title: "Example",
        url: "https://example.com/page",
        [field]: null,
      };
      const fetchImpl = vi.fn<typeof fetch>(async () =>
        Response.json({ results: [result] }),
      );

      await expect(
        callSearchAPI("test-secret", { query: "DeepSeek" }, fetchImpl),
      ).resolves.toEqual({ data: { results: [result] } });
      expect(fetchImpl).toHaveBeenCalledOnce();
    },
  );

  it("rejects unsafe result URLs and logs validation paths without response content", async () => {
    const log = vi.spyOn(structuredLogger, "warn").mockImplementation(() => {});
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json({
        results: [
          { title: "private-response-content", url: "file:///etc/passwd" },
        ],
      }),
    );

    await expect(
      callSearchAPI("test-secret", { query: "DeepSeek" }, fetchImpl),
    ).resolves.toEqual({
      error: "DeepSeek API returned an invalid response.",
    });
    expect(log).toHaveBeenCalledWith("deepseek_web_response_invalid", {
      operation: "search",
      status: 200,
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ["results", 0, "url"] }),
      ]),
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain(
      "private-response-content",
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain("test-secret");
  });

  it("retries transient server responses and does not retry other 4xx errors", async () => {
    const retryingFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(Response.json({ results: [] }));

    await expect(
      callSearchAPI("test-secret", { query: "retry" }, retryingFetch),
    ).resolves.toEqual({ data: { results: [] } });
    expect(retryingFetch).toHaveBeenCalledTimes(2);

    const rejectingFetch = vi.fn<typeof fetch>(async () =>
      Response.json({ error: { message: "Invalid query" } }, { status: 400 }),
    );
    await expect(
      callSearchAPI("test-secret", { query: "bad" }, rejectingFetch),
    ).resolves.toMatchObject({
      error: "DeepSeek API request failed (HTTP 400): Invalid query",
    });
    expect(rejectingFetch).toHaveBeenCalledOnce();
  });

  it.each([
    "http://localhost:8080/page",
    "http://127.0.0.1/page",
    "http://10.0.0.4/page",
    "http://172.20.0.4/page",
    "http://192.168.1.2/page",
    "http://169.254.10.20/page",
    "http://[::1]/page",
    "http://[fd00::1]/page",
    "https://user:password@example.com/page",
    "file:///etc/passwd",
  ])(
    "rejects unsafe fetch targets before making a request: %s",
    async (url) => {
      const fetchImpl = vi.fn<typeof fetch>();

      const result = await callFetchAPI("test-secret", { url }, fetchImpl);

      expect(result.error).toBeDefined();
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it("posts a valid fetch request to the official tool endpoint", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json({ title: "Example", content: "# Body" }),
    );

    await expect(
      callFetchAPI(
        "test-secret",
        { url: "https://example.com/page" },
        fetchImpl,
      ),
    ).resolves.toEqual({ data: { title: "Example", content: "# Body" } });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      "https://api.deepseek.com/v1/tools/fetch",
    );
  });
});
