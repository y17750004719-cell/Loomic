// use-mention-trigger.ts - Detect @ and / triggers and extract query

import { useCallback, useRef } from "react";

export interface UseMentionTriggerOptions {
  triggers: Array<"@" | "/">;
  onAtQuery?: ((query: string | null) => void) | undefined;
  onSlashQuery?: ((query: string | null) => void) | undefined;
}

export interface UseMentionTriggerReturn {
  checkTrigger: (text: string, cursorOffset: number) => void;
  clearTrigger: (trigger: "@" | "/") => void;
}

export function useMentionTrigger(
  options: UseMentionTriggerOptions
): UseMentionTriggerReturn {
  const activeTriggersRef = useRef<
    Map<string, { start: number; query: string }>
  >(new Map());

  const checkTrigger = useCallback(
    (text: string, cursorOffset: number) => {
      for (const trigger of options.triggers) {
        // Find nearest trigger position
        const beforeCursor = text.slice(0, cursorOffset);
        const lastTriggerIndex = beforeCursor.lastIndexOf(trigger);

        if (lastTriggerIndex === -1) {
          // No trigger found
          if (activeTriggersRef.current.has(trigger)) {
            activeTriggersRef.current.delete(trigger);
            if (trigger === "@") options.onAtQuery?.(null);
            if (trigger === "/") options.onSlashQuery?.(null);
          }
          continue;
        }

        // Check if trigger is at line start or after space
        const charBefore =
          lastTriggerIndex > 0 ? text[lastTriggerIndex - 1] : " ";
        const isValidPosition = charBefore === " " || charBefore === "\n";

        if (!isValidPosition) {
          if (activeTriggersRef.current.has(trigger)) {
            activeTriggersRef.current.delete(trigger);
            if (trigger === "@") options.onAtQuery?.(null);
            if (trigger === "/") options.onSlashQuery?.(null);
          }
          continue;
        }

        // Extract query (from trigger to cursor)
        const query = beforeCursor.slice(lastTriggerIndex + 1);

        // Check if query contains space (no longer valid trigger)
        if (query.includes(" ") || query.includes("\n")) {
          if (activeTriggersRef.current.has(trigger)) {
            activeTriggersRef.current.delete(trigger);
            if (trigger === "@") options.onAtQuery?.(null);
            if (trigger === "/") options.onSlashQuery?.(null);
          }
          continue;
        }

        // Valid trigger
        activeTriggersRef.current.set(trigger, {
          start: lastTriggerIndex,
          query,
        });
        if (trigger === "@") options.onAtQuery?.(query);
        if (trigger === "/") options.onSlashQuery?.(query);
      }
    },
    [options]
  );

  const clearTrigger = useCallback(
    (trigger: "@" | "/") => {
      if (activeTriggersRef.current.has(trigger)) {
        activeTriggersRef.current.delete(trigger);
        if (trigger === "@") options.onAtQuery?.(null);
        if (trigger === "/") options.onSlashQuery?.(null);
      }
    },
    [options]
  );

  return {
    checkTrigger,
    clearTrigger,
  };
}
