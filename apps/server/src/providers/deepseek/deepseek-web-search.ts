import { tool } from "langchain";
import { z } from "zod";

import { callSearchAPI } from "./deepseek-web-client.js";

const webSearchSchema = z.object({
  query: z.string().trim().min(1).max(128),
  count: z.number().int().min(1).max(50).optional(),
  ori_question: z.string().trim().min(1).max(128).optional(),
});

type WebSearchInput = z.infer<typeof webSearchSchema>;

export type WebSearchOutput = {
  result_count: number;
  results: Array<{
    title: string;
    url: string;
    snippet: string;
    summary: string;
    rerank_score: number;
    authority: number;
    site_name: string;
    site_icon?: string;
    date?: string;
  }>;
  summary: string;
};

export function createWebSearchTool(apiKey: string) {
  return tool(
    async (input: WebSearchInput): Promise<WebSearchOutput> => {
      const { data, error } = await callSearchAPI(apiKey, {
        query: input.query,
        count: input.count ?? 10,
        ...(input.ori_question ? { ori_question: input.ori_question } : {}),
        need_content: false,
      });

      if (error) throw new Error(`DeepSeek Search failed: ${error}`);
      if (!data) throw new Error("DeepSeek Search returned no data.");

      const results = [...data.results]
        .sort(
          (left, right) => (right.rerank_score ?? 0) - (left.rerank_score ?? 0),
        )
        .map((result) => ({
          title: result.title,
          url: result.url,
          snippet: result.snippet ?? "",
          summary: result.summary ?? result.snippet ?? "",
          rerank_score: result.rerank_score ?? 0,
          authority: result.authority ?? 0,
          site_name: result.site_name ?? new URL(result.url).hostname,
          ...(result.site_icon ? { site_icon: result.site_icon } : {}),
          ...(result.date ? { date: result.date } : {}),
        }));

      return {
        result_count: results.length,
        results,
        summary:
          results.length === 0
            ? `No results found for "${input.query}".`
            : `Found ${results.length} result(s) for "${input.query}".`,
      };
    },
    {
      name: "web_search",
      description:
        "Search the web for current information using DeepSeek Search. Returns ranked results with titles, URLs, snippets, and summaries.",
      schema: webSearchSchema,
    },
  );
}
