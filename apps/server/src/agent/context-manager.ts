import type { BaseMessage } from "@langchain/core/messages";
import { convertImageReferences } from "./image-reference.js";
import { estimateMessageTokens } from "./token-estimator.js";

/** Graph messages are the full history; this is a separate request-only projection. */
export class ContextManager {
  readonly persistentHistory: BaseMessage[];
  readonly modelHistory: BaseMessage[];

  constructor(
    messages: BaseMessage[],
    private readonly prefixTokens = 0,
  ) {
    this.persistentHistory = [...messages];
    this.modelHistory = convertImageReferences(messages);
  }

  get tokenUsage() {
    const total = this.modelHistory.reduce(
      (sum, message) => sum + estimateMessageTokens(message),
      0,
    );
    return { total: total + this.prefixTokens, afterPrefix: total };
  }

  checkCompactionNeeded(limit: number) {
    return this.tokenUsage.total >= limit;
  }
}
