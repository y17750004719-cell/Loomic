import { sanitizeErrorMessage } from "@/lib/error-message";
import { uploadFile } from "@/lib/server-api";
import { useCallback } from "react";
import type { WorkflowCanvasProps, WorkflowNode } from "../types";
import { loadAssetImage } from "../utils/media";
import type { WorkflowGraph } from "./use-workflow-graph";

export function useWorkflowUpload(
  { accessToken, canvas }: Pick<WorkflowCanvasProps, "canvas" | "accessToken">,
  graph: WorkflowGraph,
) {
  const {
    nodesRef,
    edgesRef,
    availableImages,
    updateNodeData,
    setNodes,
    setEdges,
  } = graph;
  const useExistingImage = useCallback(
    async (nodeId: string, assetId: string) => {
      const image = availableImages.find((item) => item.assetId === assetId);
      if (!image) return;
      try {
        const imageUrl =
          image.imageUrl ?? (await loadAssetImage(accessToken, assetId));
        updateNodeData(nodeId, {
          assetId,
          imageUrl,
          fileName: image.label,
          status: "idle",
          error: undefined,
        });
      } catch (error) {
        updateNodeData(nodeId, {
          error: sanitizeErrorMessage(error, "素材加载失败。"),
        });
      }
    },
    [accessToken, availableImages, updateNodeData],
  );

  const uploadImage = useCallback(
    async (nodeId: string, file: File, slot?: "first" | "last") => {
      const node = nodesRef.current.find((item) => item.id === nodeId);
      if (
        !node ||
        node.data.uploading ||
        node.data.status === "queued" ||
        node.data.status === "running"
      )
        return;
      if (!file.type.startsWith("image/")) {
        updateNodeData(nodeId, { error: "请选择图片文件。" });
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        updateNodeData(nodeId, { error: "图片不能超过 10 MB。" });
        return;
      }
      if (
        node.type === "image-generator" &&
        edgesRef.current.filter((edge) => edge.target === nodeId).length >= 14
      ) {
        updateNodeData(nodeId, { error: "最多可以连接 14 张参考图片。" });
        return;
      }
      updateNodeData(nodeId, {
        uploading: true,
        error: undefined,
      });
      try {
        const uploaded = await uploadFile(
          accessToken,
          file,
          canvas.projectId,
          canvas.id,
        );
        const imageUrl = await loadAssetImage(accessToken, uploaded.asset.id);
        if (!nodesRef.current.some((item) => item.id === nodeId)) return;
        if (slot) {
          updateNodeData(
            nodeId,
            slot === "first"
              ? {
                  firstFrameAssetId: uploaded.asset.id,
                  firstFrameUrl: imageUrl,
                }
              : { lastFrameAssetId: uploaded.asset.id, lastFrameUrl: imageUrl },
          );
        } else if (node.type === "image-generator") {
          const input: WorkflowNode = {
            id: crypto.randomUUID(),
            type: "image-input",
            position: {
              x: node.position.x - 340,
              y:
                node.position.y +
                120 *
                  edgesRef.current.filter((edge) => edge.target === nodeId)
                    .length,
            },
            data: {
              label: "图片素材",
              assetId: uploaded.asset.id,
              imageUrl,
              fileName: file.name,
            },
          };
          const nextNodes = [...nodesRef.current, input];
          const nextEdges = [
            ...edgesRef.current,
            {
              id: crypto.randomUUID(),
              source: input.id,
              target: nodeId,
              sourceHandle: "image",
              targetHandle: "image",
            },
          ];
          nodesRef.current = nextNodes;
          edgesRef.current = nextEdges;
          setNodes(nextNodes);
          setEdges(nextEdges);
        } else {
          updateNodeData(nodeId, {
            assetId: uploaded.asset.id,
            imageUrl,
            fileName: file.name,
            status: "idle",
            error: undefined,
          });
        }
      } catch (error) {
        updateNodeData(nodeId, {
          ...(node.type === "image-input" ? { status: "failed" as const } : {}),
          error: sanitizeErrorMessage(error, "图片上传失败，请重试。"),
        });
      } finally {
        updateNodeData(nodeId, { uploading: false });
      }
    },
    [
      nodesRef,
      edgesRef,
      accessToken,
      canvas.id,
      canvas.projectId,
      updateNodeData,
      setNodes,
      setEdges,
    ],
  );

  return { useExistingImage, uploadImage };
}
