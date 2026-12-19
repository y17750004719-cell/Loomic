import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from "@/components/ui/dialog";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { useState } from "react";

export function MidjourneyRemixDialog({
  boundary,
  trigger,
  prompt,
  onClose,
  onSubmit,
}: {
  boundary: HTMLElement;
  trigger: HTMLElement;
  prompt: string;
  onClose(): void;
  onSubmit(prompt: string): void;
}) {
  const [value, setValue] = useState(prompt);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPortal container={boundary}>
        <DialogOverlay className="pointer-events-auto absolute" />
        <DialogPrimitive.Popup
          finalFocus={() => trigger}
          className="nodrag nopan nowheel pointer-events-auto absolute top-1/2 left-1/2 z-50 grid w-full max-w-[min(24rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl bg-background p-4 text-sm shadow-xl ring-1 ring-foreground/10 outline-none"
        >
          <DialogTitle>改词重绘</DialogTitle>
          <DialogDescription>本次动作使用修改后的提示词。</DialogDescription>
          <textarea
            aria-label="Remix 提示词"
            className="min-h-28 rounded border bg-card p-2"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
          <div className="flex justify-end gap-2">
            <DialogClose render={<Button variant="outline" />}>
              取消
            </DialogClose>
            <Button
              disabled={!value.trim()}
              onClick={() => onSubmit(value.trim())}
            >
              确认改词重绘
            </Button>
          </div>
        </DialogPrimitive.Popup>
      </DialogPortal>
    </Dialog>
  );
}
