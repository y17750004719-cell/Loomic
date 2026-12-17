"use client";

import { MessageMentionPicker } from "@/components/canvas-image-picker";
import { Button } from "@/components/ui/button";
import { SortableAttachmentStrip } from "@/components/ui/motif/sortable-attachment-strip";
import { assetPreviewUrl } from "@/lib/local-media-url";
import { type MjParams, mjVersion } from "@loomic/shared";
import { useState } from "react";
import { useWorkflowCanvas } from "../workflow-context";

export function MidjourneyReferences({
  params,
  change,
  consistencyOnly = false,
}: {
  params: MjParams;
  change(patch: Partial<MjParams>): void;
  consistencyOnly?: boolean;
}) {
  const context = useWorkflowCanvas();
  const version = mjVersion(params.version, params.customVersion ?? "7");
  const [picker, setPicker] = useState<"image" | "style" | "consistency">();
  const [error, setError] = useState("");
  function add(kind: "image" | "style" | "consistency", id: string) {
    if (kind === "image")
      change({
        imageRefs: [...new Set([...params.imageRefs, id])].slice(0, 5),
      });
    else if (kind === "style")
      change({
        srefItems: [
          ...params.srefItems,
          { kind: "asset" as const, value: id },
        ].slice(0, 4),
      });
    else
      change({
        consistencyRefs: [
          ...params.consistencyRefs,
          { kind: "asset" as const, value: id },
        ].slice(0, 3),
      });
  }
  const kinds = consistencyOnly
    ? (["consistency"] as const)
    : (["image", "style"] as const);
  return (
    <div className="space-y-3">
      {kinds.map((kind) => (
        <fieldset
          disabled={kind === "consistency" && !version.consistency}
          key={kind}
          className="space-y-2"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-24 text-xs">
              {kind === "image"
                ? "垫图"
                : kind === "style"
                  ? "风格参考"
                  : version.consistency === "oref"
                    ? "主体参考 --oref"
                    : version.consistency === "cref"
                      ? "角色参考 --cref"
                      : "一致性参考"}
            </span>
            {kind !== "image" && (
              <input
                aria-label={
                  kind === "style" ? "添加风格参考" : "添加一致性参考"
                }
                placeholder={
                  kind === "style" ? "风格码 / random / HTTPS URL" : "HTTPS URL"
                }
                className="min-w-32 flex-1 rounded-lg border border-border bg-transparent px-3 py-2 text-xs"
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  const value = event.currentTarget.value.trim();
                  if (!value) return;
                  if (kind === "consistency") {
                    if (!/^https:\/\//i.test(value)) {
                      setError("一致性参考请输入 HTTPS URL。");
                      return;
                    }
                    change({
                      consistencyRefs: [
                        ...params.consistencyRefs,
                        { kind: "url" as const, value },
                      ].slice(0, 3),
                    });
                    setError("");
                    event.currentTarget.value = "";
                    return;
                  }
                  const reference = {
                    kind: (value === "random"
                      ? "random"
                      : /^https:\/\//i.test(value)
                        ? "url"
                        : "code") as "random" | "url" | "code",
                    value,
                  };
                  change({
                    srefItems: [...params.srefItems, reference].slice(0, 4),
                  });
                  event.currentTarget.value = "";
                }}
              />
            )}
            <Button
              size="sm"
              variant="outline"
              type="button"
              onClick={() => setPicker(kind)}
            >
              画布选图
            </Button>
            <label className="cursor-pointer rounded-lg border border-border px-2 py-1.5 text-xs">
              上传
              <input
                aria-label={`上传${kind}`}
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file || !context.uploadAsset) return;
                  try {
                    add(kind, await context.uploadAsset(file));
                  } catch (cause) {
                    setError(
                      cause instanceof Error ? cause.message : "上传失败。",
                    );
                  }
                  event.target.value = "";
                }}
              />
            </label>
          </div>
          {kind === "image" && (
            <SortableAttachmentStrip
              label="Midjourney 垫图"
              items={params.imageRefs.map((id, index) => ({
                id,
                name: `垫图 ${index + 1}`,
                src: assetPreviewUrl(id, 256),
                onRemove: () =>
                  change({
                    imageRefs: params.imageRefs.filter((item) => item !== id),
                  }),
              }))}
              onReorder={(from, to) => {
                const imageRefs = [...params.imageRefs];
                const [item] = imageRefs.splice(from, 1);
                if (item) {
                  imageRefs.splice(to, 0, item);
                  change({ imageRefs });
                }
              }}
            />
          )}
          {(kind === "style"
            ? params.srefItems
            : kind === "consistency"
              ? params.consistencyRefs
              : []
          ).map((item, index) => (
            <div
              key={`${item.value}-${index}`}
              className="flex items-center gap-2 rounded-lg bg-muted/30 px-2 py-1 text-xs"
            >
              {item.kind === "asset" ? (
                <img
                  alt="参考图"
                  className="size-8 rounded object-cover"
                  src={assetPreviewUrl(item.value, 256)}
                />
              ) : (
                <span className="min-w-0 flex-1 truncate">{item.value}</span>
              )}
              <button
                aria-label={`移除${kind} ${index + 1}`}
                type="button"
                onClick={() =>
                  kind === "style"
                    ? change({
                        srefItems: params.srefItems.filter(
                          (_, itemIndex) => itemIndex !== index,
                        ),
                      })
                    : change({
                        consistencyRefs: params.consistencyRefs.filter(
                          (_, itemIndex) => itemIndex !== index,
                        ),
                      })
                }
              >
                ×
              </button>
            </div>
          ))}
        </fieldset>
      ))}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      {picker && (
        <MessageMentionPicker
          items={context.availableImages.map((image) => ({
            kind: "canvas-image" as const,
            id: image.assetId,
            assetId: image.assetId,
            name: image.label,
            thumbnailUrl: image.imageUrl ?? "",
            mimeType: "image/png",
            url: image.imageUrl ?? "",
          }))}
          onSelect={(item) => {
            if (item.kind === "canvas-image") add(picker, item.assetId);
            setPicker(undefined);
          }}
          onClose={() => setPicker(undefined)}
        />
      )}
    </div>
  );
}
