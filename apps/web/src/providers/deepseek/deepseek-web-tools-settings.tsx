"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function DeepSeekWebToolsSettings({
  enabled,
  canEnable,
  onChange,
}: {
  enabled: boolean;
  canEnable: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  function handleChange(checked: boolean) {
    if (checked && !enabled) {
      setConfirmOpen(true);
      return;
    }
    onChange(checked);
  }

  return (
    <section className="space-y-3 border-t pt-4">
      <div>
        <h3 className="text-sm font-medium">DeepSeek Web Tools</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Search and Fetch use the official DeepSeek API key independently from
          the chat model.
        </p>
      </div>

      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={enabled}
          disabled={!canEnable && !enabled}
          onChange={(event) => handleChange(event.target.checked)}
          className="mt-0.5"
        />
        <span>Enable Search and Fetch</span>
      </label>
      {!canEnable && !enabled && (
        <p className="text-xs text-muted-foreground">
          Add a DeepSeek API key to enable web tools.
        </p>
      )}

      <div className="space-y-1 text-xs text-muted-foreground">
        <p>Each successful Search or Fetch request costs ¥5 per 1,000 calls.</p>
        <p>Limits: Search 100 QPS; Fetch 25 QPS per account and domain.</p>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Enable DeepSeek Web Tools?</DialogTitle>
            <DialogDescription>
              Successful Search and Fetch requests are billed at ¥5 per 1,000
              calls for each tool. Enabling makes both tools available to
              supported chat models.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                onChange(true);
                setConfirmOpen(false);
              }}
            >
              Enable web tools
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
