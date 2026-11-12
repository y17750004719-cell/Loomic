import { useCallback, useEffect, useRef } from "react";
import { fetchAsset, loadAssetImage } from "../utils/media";
import type { WorkflowGraph } from "./use-workflow-graph";

export function useWorkflowMedia(accessToken: string, graph: WorkflowGraph) {
  const { nodesRef, updateNodeData } = graph;
  const mediaKey = graph.nodes
    .map((node) =>
      [
        node.id,
        node.data.assetId,
        node.data.currentOutputId,
        node.data.firstFrameAssetId,
        node.data.lastFrameAssetId,
      ].join(":"),
    )
    .join("|");
  const videoUrlsRef = useRef(new Set<string>());
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const url of videoUrlsRef.current) URL.revokeObjectURL(url);
      videoUrlsRef.current.clear();
    };
  }, []);

  const loadOutputMedia = useCallback(
    async (assetId: string, mimeType: string) => {
      if (!mimeType.startsWith("video/"))
        return { imageUrl: await loadAssetImage(accessToken, assetId) };
      const blob = await (await fetchAsset(accessToken, assetId)).blob();
      if (!mountedRef.current) throw new Error("画布已关闭");
      const videoUrl = URL.createObjectURL(blob);
      videoUrlsRef.current.add(videoUrl);
      return { videoUrl };
    },
    [accessToken],
  );

  const selectOutput = useCallback(
    async (nodeId: string, outputId: string) => {
      const node = nodesRef.current.find((item) => item.id === nodeId);
      const output = node?.data.outputs?.find((item) => item.id === outputId);
      if (!node || !output) return;
      try {
        const media =
          output.imageUrl || output.videoUrl
            ? {
                ...(output.imageUrl ? { imageUrl: output.imageUrl } : {}),
                ...(output.videoUrl ? { videoUrl: output.videoUrl } : {}),
              }
            : await loadOutputMedia(output.assetId, output.mimeType);
        const current = nodesRef.current.find((item) => item.id === nodeId);
        updateNodeData(nodeId, {
          currentOutputId: outputId,
          outputs: current?.data.outputs?.map((item) =>
            item.id === outputId ? { ...item, ...media } : item,
          ),
        });
      } catch {
        updateNodeData(nodeId, { error: "无法加载这张历史图片。" });
      }
    },
    [loadOutputMedia, updateNodeData, nodesRef],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: Rehydrate when persistent asset references change.
  useEffect(() => {
    let cancelled = false;
    const hydrate = async () => {
      for (const node of nodesRef.current) {
        for (const slot of ["first", "last"] as const) {
          const frameAssetId =
            slot === "first"
              ? node.data.firstFrameAssetId
              : node.data.lastFrameAssetId;
          if (
            !frameAssetId ||
            (slot === "first"
              ? node.data.firstFrameUrl
              : node.data.lastFrameUrl)
          )
            continue;
          try {
            const url = await loadAssetImage(accessToken, frameAssetId);
            if (cancelled) return;
            const current = nodesRef.current.find(
              (item) => item.id === node.id,
            );
            if (
              (slot === "first"
                ? current?.data.firstFrameAssetId
                : current?.data.lastFrameAssetId) === frameAssetId
            )
              updateNodeData(
                node.id,
                slot === "first"
                  ? { firstFrameUrl: url }
                  : { lastFrameUrl: url },
              );
          } catch {
            /* Leave the stored asset available for the next run. */
          }
        }
        const output =
          node.type === "image-generator" || node.type === "video-generator"
            ? node.data.outputs?.find(
                (item) => item.id === node.data.currentOutputId,
              )
            : undefined;
        const assetId =
          node.type === "image-input" ? node.data.assetId : output?.assetId;
        if (
          typeof assetId !== "string" ||
          (node.type === "image-input"
            ? node.data.imageUrl
            : output?.imageUrl || output?.videoUrl)
        )
          continue;
        try {
          const media = await loadOutputMedia(
            assetId,
            output?.mimeType ?? "image/png",
          );
          if (cancelled) return;
          if (node.type === "image-input") {
            if (
              nodesRef.current.find((item) => item.id === node.id)?.data
                .assetId === assetId
            ) {
              updateNodeData(node.id, media);
            }
          } else if (output) {
            const current = nodesRef.current.find(
              (item) => item.id === node.id,
            );
            updateNodeData(node.id, {
              outputs: current?.data.outputs?.map((item) =>
                item.id === output.id ? { ...item, ...media } : item,
              ),
            });
          }
        } catch {
          // Missing or expired URLs are refreshed again when the user selects an output.
        }
      }
    };
    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [accessToken, loadOutputMedia, updateNodeData, nodesRef, mediaKey]);

  return { loadOutputMedia, selectOutput };
}
export type LoadOutputMedia = ReturnType<
  typeof useWorkflowMedia
>["loadOutputMedia"];
