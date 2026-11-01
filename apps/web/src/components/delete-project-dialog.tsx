"use client";

import { motion } from "framer-motion";
import { Loader2 } from "lucide-react";
import { useState } from "react";

import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./ui/dialog";

interface DeleteProjectDialogProps {
  open: boolean;
  deleting: boolean;
  onConfirm: (permanent: boolean) => void;
  onCancel: () => void;
}

export function DeleteProjectDialog({
  open,
  deleting,
  onConfirm,
  onCancel,
}: DeleteProjectDialogProps) {
  const [permanent, setPermanent] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v && !deleting) {
          setPermanent(false);
          onCancel();
        }
      }}
    >
      <DialogContent className="sm:max-w-sm" showCloseButton={false}>
        <DialogTitle>删除此项目？</DialogTitle>
        <DialogDescription>
          项目中的画布、聊天记录和媒体将移入回收站，7
          天内可恢复；之后清除后台记录和项目文件。其他项目仍在使用的媒体会保留。
        </DialogDescription>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={permanent}
            disabled={deleting}
            onChange={(event) => setPermanent(event.target.checked)}
          />
          立即删除，跳过 7 天恢复期
        </label>
        {permanent && (
          <p className="text-sm text-destructive">
            立即清除项目的后台记录和文件，无法通过回收站恢复。
          </p>
        )}
        <div className="mt-4 flex items-center justify-end gap-3">
          <Button
            variant="ghost"
            onClick={() => {
              setPermanent(false);
              onCancel();
            }}
            disabled={deleting}
            className="rounded-xl"
          >
            取消
          </Button>
          <Button
            onClick={() => onConfirm(permanent)}
            disabled={deleting}
            className="rounded-xl bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {deleting ? (
              <motion.span
                animate={{ rotate: 360 }}
                transition={{
                  duration: 0.8,
                  repeat: Number.POSITIVE_INFINITY,
                  ease: "linear",
                }}
                className="flex items-center justify-center"
              >
                <Loader2 size={16} />
              </motion.span>
            ) : permanent ? (
              "立即删除"
            ) : (
              "移入回收站"
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
