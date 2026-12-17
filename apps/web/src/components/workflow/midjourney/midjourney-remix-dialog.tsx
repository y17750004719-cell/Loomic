import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useState } from "react";
export function MidjourneyRemixDialog({
  prompt,
  onClose,
  onSubmit,
}: { prompt: string; onClose(): void; onSubmit(prompt: string): void }) {
  const [value, setValue] = useState(prompt);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogTitle>改词重绘</DialogTitle>
        <DialogDescription>本次动作使用修改后的提示词。</DialogDescription>
        <textarea
          aria-label="Remix 提示词"
          className="min-h-28 rounded border bg-card p-2"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <Button disabled={!value.trim()} onClick={() => onSubmit(value.trim())}>
          确认改词重绘
        </Button>
      </DialogContent>
    </Dialog>
  );
}
