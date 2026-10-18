import type { ContentBlock, MessageMention } from "@loomic/shared";
import type React from "react";
import type { ImageAttachmentState } from "../hooks/use-image-attachments";

export interface RichTextInputProps {
  value?: string;
  onChange: (value: string) => void;
  onAtQuery?: ((query: string | null) => void) | undefined;
  onSlashQuery?: ((query: string | null) => void) | undefined;
  onInlineBlocksChange?: ((blocks: ContentBlock[]) => void) | undefined;
  onKeyDown?: ((e: React.KeyboardEvent) => void) | undefined;
  onPaste?: ((e: React.ClipboardEvent) => void) | undefined;
  onMentionsChange?: ((mentions: MessageMention[]) => void) | undefined;
  attachments?: ImageAttachmentState[] | undefined;
  onRemoveAttachment?: ((id: string) => void) | undefined;
  onRetryAttachment?: ((id: string) => void) | undefined;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
}
