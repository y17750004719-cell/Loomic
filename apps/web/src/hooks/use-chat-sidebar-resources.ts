import { useCallback, useEffect, useRef, useState } from "react";

import type { MessageMention } from "@loomic/shared";
import type { CanvasSelectedElement } from "../components/canvas-editor";
import type {
  BrandKitMentionItem,
  CanvasImageItem,
  MessageMentionPickerItem,
  SkillMentionItem,
} from "../components/canvas-image-picker";
import type { ChatInputHandle } from "../components/chat-input";
import type { SkillCommandItem } from "../components/skill-command-picker";
import { fetchBrandKit } from "../lib/brand-kit-api";
import { fetchWorkspaceSkills } from "../lib/server-api";
import { useImageAttachments } from "./use-image-attachments";

export function useChatSidebarResources({
  accessToken,
  accessTokenRef,
  currentBrandKitId,
  onRequestCanvasImages,
  selectedCanvasElements,
  chatInputRef,
}: {
  accessToken: string;
  accessTokenRef: React.RefObject<string>;
  currentBrandKitId?: string | null | undefined;
  onRequestCanvasImages?: (() => CanvasImageItem[]) | undefined;
  selectedCanvasElements?: CanvasSelectedElement[] | undefined;
  chatInputRef: React.RefObject<ChatInputHandle | null>;
}) {
  const [atQuery, setAtQuery] = useState<string | null>(null);
  const [slashQuery, setSlashQuery] = useState<string | null>(null);
  const [brandKitMentionItems, setBrandKitMentionItems] = useState<
    BrandKitMentionItem[]
  >([]);
  const [skillMentionItems, setSkillMentionItems] = useState<
    SkillMentionItem[]
  >([]);
  const canvasSelectionRef = useRef(new Set<string>());
  const automaticCanvasRefsRef = useRef(new Map<string, string>());
  const suppressedCanvasRefsRef = useRef(new Set<string>());
  const {
    attachments,
    addFiles,
    addCanvasRef,
    retryUpload,
    removeAttachment,
    clearAll,
    isUploading,
    readyAttachments,
  } = useImageAttachments(accessToken);
  const canvasImageItems = onRequestCanvasImages?.() ?? [];

  useEffect(() => {
    const selectedIds = new Set(
      (selectedCanvasElements ?? [])
        .filter((element) => element.type === "image" && element.fileId)
        .map((element) => element.id),
    );
    for (const assetId of canvasSelectionRef.current) {
      if (selectedIds.has(assetId)) continue;
      suppressedCanvasRefsRef.current.delete(assetId);
      const attachmentId = automaticCanvasRefsRef.current.get(assetId);
      if (attachmentId) removeAttachment(attachmentId);
      automaticCanvasRefsRef.current.delete(assetId);
    }
    canvasSelectionRef.current = selectedIds;
    for (const [assetId, attachmentId] of automaticCanvasRefsRef.current) {
      if (
        selectedIds.has(assetId) &&
        !attachments.some((attachment) => attachment.id === attachmentId)
      ) {
        suppressedCanvasRefsRef.current.add(assetId);
        automaticCanvasRefsRef.current.delete(assetId);
      }
    }
    for (const item of canvasImageItems) {
      if (
        !selectedIds.has(item.assetId) ||
        suppressedCanvasRefsRef.current.has(item.assetId)
      )
        continue;
      const existing = attachments.find(
        (attachment) =>
          attachment.source === "canvas-ref" &&
          attachment.assetId === item.assetId,
      );
      const id = addCanvasRef({
        assetId: item.assetId,
        url: item.url,
        mimeType: item.mimeType,
        name: item.name,
      });
      if (!existing) automaticCanvasRefsRef.current.set(item.assetId, id);
    }
  }, [
    addCanvasRef,
    attachments,
    canvasImageItems,
    removeAttachment,
    selectedCanvasElements,
  ]);

  const handleRemoveAttachment = useCallback(
    (id: string) => {
      const attachment = attachments.find((item) => item.id === id);
      if (attachment?.source === "canvas-ref" && attachment.assetId) {
        automaticCanvasRefsRef.current.delete(attachment.assetId);
        if (canvasSelectionRef.current.has(attachment.assetId))
          suppressedCanvasRefsRef.current.add(attachment.assetId);
      }
      removeAttachment(id);
    },
    [attachments, removeAttachment],
  );

  const clearComposerAttachments = useCallback(() => {
    for (const assetId of canvasSelectionRef.current)
      suppressedCanvasRefsRef.current.add(assetId);
    automaticCanvasRefsRef.current.clear();
    clearAll();
  }, [clearAll]);

  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;
    fetchWorkspaceSkills(accessToken)
      .then((data) => {
        if (cancelled) return;
        setSkillMentionItems(
          (data.skills ?? [])
            .filter((skill) => skill.enabled)
            .map((skill) => ({
              kind: "skill" as const,
              id: skill.id,
              label: skill.name,
              slug: skill.slug,
              description: skill.description,
            })),
        );
      })
      .catch(() => {
        if (!cancelled) setSkillMentionItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  useEffect(() => {
    if (!currentBrandKitId) {
      setBrandKitMentionItems([]);
      return;
    }
    let cancelled = false;
    fetchBrandKit(accessTokenRef.current, currentBrandKitId)
      .then((kit) => {
        if (cancelled) return;
        setBrandKitMentionItems(
          kit.assets.map((asset) => ({
            kind: "brand-kit-asset" as const,
            id: asset.id,
            label: asset.display_name,
            assetType: asset.asset_type,
            ...(asset.text_content !== null
              ? { textContent: asset.text_content }
              : {}),
            ...(asset.file_url !== null ? { fileUrl: asset.file_url } : {}),
            thumbnailUrl:
              asset.asset_type === "logo" || asset.asset_type === "image"
                ? asset.file_url
                : null,
          })),
        );
      })
      .catch(() => {
        if (!cancelled) setBrandKitMentionItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [accessTokenRef, currentBrandKitId]);

  const handleMentionSelect = useCallback(
    (item: MessageMentionPickerItem) => {
      if (item.kind === "canvas-image") {
        automaticCanvasRefsRef.current.delete(item.assetId);
        suppressedCanvasRefsRef.current.delete(item.assetId);
        const id = addCanvasRef({
          assetId: item.assetId,
          url: item.url,
          mimeType: item.mimeType,
          name: item.name,
        });
        chatInputRef.current?.replaceTriggerWithImage(
          {
            id,
            assetId: item.assetId,
            url: item.url,
            mimeType: item.mimeType,
            source: "canvas-ref",
            name: item.name,
            managed: true,
          },
          "@",
        );
      } else if (item.kind === "brand-kit-asset") {
        const mention: MessageMention = {
          mentionType: "brand-kit-asset",
          id: item.id,
          label: item.label,
          assetType: item.assetType,
          ...(item.textContent !== undefined
            ? { textContent: item.textContent }
            : {}),
          ...(item.fileUrl !== undefined ? { fileUrl: item.fileUrl } : {}),
        };
        chatInputRef.current?.replaceTriggerWithMention(mention, "@");
      }
      setAtQuery(null);
    },
    [addCanvasRef, chatInputRef],
  );

  const handleSkillSelect = useCallback(
    (skill: SkillCommandItem) => {
      chatInputRef.current?.replaceTriggerWithMention(
        {
          mentionType: "skill",
          id: skill.id,
          label: skill.label,
          slug: skill.slug,
        },
        "/",
      );
      setSlashQuery(null);
    },
    [chatInputRef],
  );

  const mentionItems: MessageMentionPickerItem[] = [
    ...canvasImageItems,
    ...brandKitMentionItems,
  ];
  const skillItems: SkillCommandItem[] = skillMentionItems.map((item) => ({
    id: item.id,
    label: item.label,
    slug: item.slug,
    description: item.description || "",
    category: "Custom",
  }));

  return {
    attachments,
    addFiles,
    addCanvasRef,
    retryUpload,
    removeAttachment,
    clearAll,
    isUploading,
    readyAttachments,
    atQuery,
    setAtQuery,
    slashQuery,
    setSlashQuery,
    canvasImageItems,
    mentionItems,
    skillItems,
    handleRemoveAttachment,
    clearComposerAttachments,
    handleMentionSelect,
    handleSkillSelect,
  };
}
