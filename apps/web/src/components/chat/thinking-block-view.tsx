"use client";

import { memo } from "react";

export const ThinkingBlockView = memo(function ThinkingBlockView({
  thinking,
}: { thinking: string }) {
  return (
    <p className="whitespace-pre-wrap break-words px-2 py-1 text-xs leading-relaxed text-muted-foreground">
      {thinking}
    </p>
  );
});
