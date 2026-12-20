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
import { Switch } from "@/components/ui/switch";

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
        <h3 className="text-sm font-medium">DeepSeek 联网工具</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          搜索与网页抓取独立使用官方 DeepSeek API Key，不受对话模型影响。
        </p>
      </div>

      <div className="flex items-start gap-2 text-sm">
        <Switch
          aria-label="启用联网搜索与网页抓取"
          checked={enabled}
          disabled={!canEnable && !enabled}
          onCheckedChange={handleChange}
        />
        <span>启用联网搜索与网页抓取</span>
      </div>
      {!canEnable && !enabled && (
        <p className="text-xs text-muted-foreground">
          添加 DeepSeek API Key 后即可启用联网工具。
        </p>
      )}

      <div className="space-y-1 text-xs text-muted-foreground">
        <p>每 1,000 次成功的搜索或抓取请求收费 ¥5。</p>
        <p>限制：搜索 100 QPS，抓取按账户和域名分别为 25 QPS。</p>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>启用 DeepSeek 联网工具？</DialogTitle>
            <DialogDescription>
              搜索和网页抓取每项每 1,000 次成功请求收费
              ¥5。启用后，支持的对话模型即可使用这两项工具。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              onClick={() => {
                onChange(true);
                setConfirmOpen(false);
              }}
            >
              确认启用
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
