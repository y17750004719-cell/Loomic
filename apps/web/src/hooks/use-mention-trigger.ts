// use-mention-trigger.ts - Detect @ and / triggers and extract query

import { useCallback, useMemo, useRef } from "react";
import { triggerBeforeCaret } from "../components/rich-text-dom";

export interface UseMentionTriggerOptions {
  editorRef: React.RefObject<HTMLDivElement | null>;
  getRange: () => Range | null;
  onAtQuery?: ((query: string | null) => void) | undefined;
  onSlashQuery?: ((query: string | null) => void) | undefined;
}

export interface UseMentionTriggerReturn {
  check: (range?: Range | null) => void;
  clear: (trigger?: "@" | "/") => void;
}

export function useMentionTrigger(
  options: UseMentionTriggerOptions,
): UseMentionTriggerReturn {
  const activeTriggersRef = useRef(new Set<"@" | "/">());
  const report = useCallback(
    (trigger: "@" | "/", query: string | null) => {
      if (query === null) activeTriggersRef.current.delete(trigger);
      else activeTriggersRef.current.add(trigger);
      if (trigger === "@") options.onAtQuery?.(query);
      else options.onSlashQuery?.(query);
    },
    [options.onAtQuery, options.onSlashQuery],
  );

  const check = useCallback(
    (range = options.getRange()) => {
      const root = options.editorRef.current;
      report(
        "@",
        range ? (triggerBeforeCaret(root, range, "@")?.query ?? null) : null,
      );
      report(
        "/",
        range ? (triggerBeforeCaret(root, range, "/")?.query ?? null) : null,
      );
    },
    [options.editorRef, options.getRange, report],
  );

  const clear = useCallback(
    (trigger?: "@" | "/") => {
      if (trigger) report(trigger, null);
      else {
        report("@", null);
        report("/", null);
      }
    },
    [report],
  );

  return useMemo(() => ({ check, clear }), [check, clear]);
}
