import { tool } from "langchain";
import { z } from "zod";

import { callFetchAPI } from "./deepseek-web-client.js";

const webFetchSchema = z.object({
  url: z.string().url().min(1).max(8192),
});

type WebFetchInput = z.infer<typeof webFetchSchema>;

export type WebFetchOutput = {
  title: string;
  url: string;
  content: string;
  content_length: number;
};

const MAX_CONTENT_LENGTH = 50_000;
const TRUNCATION_NOTICE = "\n\n[Content truncated due to length limit]";

export function createWebFetchTool(apiKey: string) {
  return tool(
    async (input: WebFetchInput): Promise<WebFetchOutput> => {
      const { data, error } = await callFetchAPI(apiKey, { url: input.url });
      if (error) throw new Error(`DeepSeek Fetch failed: ${error}`);
      if (!data) throw new Error("DeepSeek Fetch returned no data.");

      return {
        title: data.title,
        url: input.url,
        content:
          data.content.length > MAX_CONTENT_LENGTH
            ? `${data.content.slice(0, MAX_CONTENT_LENGTH - TRUNCATION_NOTICE.length)}${TRUNCATION_NOTICE}`
            : data.content,
        content_length: data.content.length,
      };
    },
    {
      name: "web_fetch",
      description:
        "Fetch a public web page and return its title and Markdown content using DeepSeek Fetch.",
      schema: webFetchSchema,
    },
  );
}
