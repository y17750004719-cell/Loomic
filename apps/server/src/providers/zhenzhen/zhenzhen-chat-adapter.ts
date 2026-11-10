import { ChatOpenAICompletions } from "@langchain/openai";
import { ZHENZHEN_CHAT_CONFIG } from "./zhenzhen-config.js";

export function createZhenzhenChatModel(options: {
  apiKey: string;
  modelName: string;
  maxTokens: number;
  fetchImpl?: typeof fetch;
}): ChatOpenAICompletions {
  return new ChatOpenAICompletions({
    apiKey: options.apiKey,
    model: options.modelName,
    maxTokens: options.maxTokens,
    streaming: true,
    maxRetries: 1,
    configuration: {
      baseURL: ZHENZHEN_CHAT_CONFIG.baseUrl,
      ...(options.fetchImpl ? { fetch: options.fetchImpl } : {}),
    },
  });
}
