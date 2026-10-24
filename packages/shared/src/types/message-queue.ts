import type {
  ContentBlock,
  ImageAttachment,
  MessageMention,
} from "../contracts.js";

export interface DraftMessage {
  text: string;
  contentBlocks: ContentBlock[];
  attachments: (ImageAttachment & { source: "upload" | "canvas-ref" })[];
  mentions: MessageMention[];
}

export interface QueuedMessage extends DraftMessage {
  id: string;
  queuedAt: Date;
  status: "pending" | "sending" | "sent" | "failed";
}

export interface MessageQueueState {
  queue: QueuedMessage[];
  isProcessing: boolean;
}
