import { sanitizeErrorMessage } from "@/lib/error-message";
import { uploadFile } from "@/lib/server-api";
import { useCallback } from "react";
import type {
  WorkflowCanvasContextValue,
  WorkflowCanvasProps,
  WorkflowNode,
} from "../types";
import { loadAssetImage } from "../utils/media";
import {
  type WorkflowGraph,
  connectWorkflowImageReference,
} from "./use-workflow-graph";

export function useWorkflowUpload(
  {
    accessToken,
    canvas,
    imageModels,
  }: Pick<WorkflowCanvasProps, "canvas" | "accessToken" | "imageModels">,
  graph: WorkflowGraph,
) {
  const { nodesRef, edgesRef, updateNodeData, setNodes, setEdges } = graph;
  const uploadImage = useCallback<WorkflowCanvasContextValue["uploadImage"]>(
    async (nodeId, file, slot) => {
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
      const imageInputLimit =
        imageModels.find((item) => item.id === node.data.model)
          ?.imageCapabilities?.maxInputImages ?? 14;
      if (
        node.type === "image-generator" &&
        edgesRef.current.filter((edge) => edge.target === nodeId).length >=
          imageInputLimit
      ) {
        updateNodeData(nodeId, {
          error: `最多可以连接 ${imageInputLimit} 张参考图片。`,
        });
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
        if (typeof slot === "string") {
          updateNodeData(
            nodeId,
            slot === "first"
              ? {
                  firstFrameAssetId: uploaded.asset.id,
                  firstFrameUrl: imageUrl,
                }
              : { lastFrameAssetId: uploaded.asset.id, lastFrameUrl: imageUrl },
          );
        } else if (slot || node.type === "image-generator") {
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
          const nextEdges = slot
            ? connectWorkflowImageReference(
                nextNodes,
                edgesRef.current,
                input.id,
                nodeId,
                slot.portId,
              )
            : [
                ...edgesRef.current,
                {
                  id: crypto.randomUUID(),
                  source: input.id,
                  target: nodeId,
                  sourceHandle: "image",
                  targetHandle: "image",
                },
              ];
          if (!nextEdges) {
            updateNodeData(nodeId, { error: "图片输入位已更改，请重新选择。" });
            return;
          }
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
      imageModels,
    ],
  );

  return { uploadImage };
}
