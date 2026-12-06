import { sanitizeErrorMessage } from "@/lib/error-message";
import { getImageDisplayDimensions } from "@/lib/media-display-dimensions";
import { uploadFile } from "@/lib/server-api";
import { useCallback } from "react";
import type {
  WorkflowCanvasContextValue,
  WorkflowCanvasProps,
  WorkflowNode,
} from "../types";
import { orderUploadedVideoFrame } from "../utils/reference-order";
import {
  type WorkflowGraph,
  connectWorkflowImageReference,
} from "./use-workflow-graph";

export const MAX_WORKFLOW_IMAGE_FILE_SIZE = 10 * 1024 * 1024;

function normalizeImageMimeType(value: string | null | undefined) {
  const mime = value?.split(";", 1)[0]?.trim().toLowerCase();
  return mime && /^image\/[a-z0-9.+-]+$/.test(mime) ? mime : undefined;
}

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
      if (file.size > MAX_WORKFLOW_IMAGE_FILE_SIZE) {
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
        const currentNode = nodesRef.current.find((item) => item.id === nodeId);
        if (!currentNode) return;
        const mimeType =
          normalizeImageMimeType(uploaded.asset.mimeType) ??
          normalizeImageMimeType(file.type);
        if (typeof slot === "string") {
          updateNodeData(nodeId, {
            referenceImageOrder: orderUploadedVideoFrame(
              currentNode,
              nodesRef.current,
              edgesRef.current,
              slot,
            ),
            ...(slot === "first"
              ? {
                  firstFrameAssetId: uploaded.asset.id,
                  firstFrameUrl: undefined,
                }
              : {
                  lastFrameAssetId: uploaded.asset.id,
                  lastFrameUrl: undefined,
                }),
          });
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
              fileName: file.name,
              ...(mimeType ? { mimeType } : {}),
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
            imageUrl: undefined,
            aspectRatio: undefined,
            fileName: file.name,
            mimeType,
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

  const uploadAsset = useCallback(
    async (file: File) =>
      (await uploadFile(accessToken, file, canvas.projectId, canvas.id)).asset
        .id,
    [accessToken, canvas.projectId, canvas.id],
  );
  const appendImage = useCallback(
    (sourceId: string, data: WorkflowNode["data"], type = "image-input") => {
      const source = nodesRef.current.find((node) => node.id === sourceId);
      if (!source) throw new Error("原图节点已不存在。");
      if (nodesRef.current.length >= 500)
        throw new Error("画布最多容纳 500 个节点。");
      const position = {
        x:
          source.position.x +
          (source.measured?.width ?? source.width ?? 320) +
          32,
        y: source.position.y,
      };
      const size = getImageDisplayDimensions(data.aspectRatio ?? "1:1");
      for (const node of [...nodesRef.current].sort(
        (a, b) => a.position.y - b.position.y,
      )) {
        const fallback = getImageDisplayDimensions(
          node.data.aspectRatio ?? "1:1",
        );
        const width = node.measured?.width ?? node.width ?? fallback.width;
        const height = node.measured?.height ?? node.height ?? fallback.height;
        if (
          node.position.x < position.x + size.width &&
          node.position.x + width > position.x &&
          node.position.y < position.y + size.height &&
          node.position.y + height > position.y
        ) {
          position.y = node.position.y + height + 32;
        }
      }
      const id = crypto.randomUUID();
      const next = [
        ...nodesRef.current,
        { id, type, position, data, ...(type === "layer-frame" ? size : {}) },
      ];
      nodesRef.current = next;
      setNodes(next);
      return id;
    },
    [nodesRef, setNodes],
  );

  return { uploadImage, uploadAsset, appendImage };
}
