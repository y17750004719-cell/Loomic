import { getDisplayDimensions as getImageDisplayDimensions } from "@/lib/canvas-image-generator";
import { getDisplayDimensions as getVideoDisplayDimensions } from "@/lib/canvas-video-generator";
import {
  type WorkflowCanvasDetail,
  isValidWorkflowConnection,
} from "@loomic/shared";
import {
  type Connection,
  type Edge,
  type Viewport,
  addEdge,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from "@xyflow/react";
import { useCallback, useMemo, useRef, useState } from "react";
import type {
  ImageReference,
  WorkflowNode,
  WorkflowNodeData,
  WorkflowNodeType,
} from "../types";

export function useWorkflowGraph(canvas: WorkflowCanvasDetail, rightInset = 0) {
  const initialNodes = useMemo<WorkflowNode[]>(
    () =>
      canvas.content.nodes.map(({ width, height, ...node }) => ({
        ...node,
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
        type: node.type,
        data: node.data as WorkflowNodeData,
      })),
    [canvas.content.nodes],
  );
  const [nodes, setNodes, onNodesChange] =
    useNodesState<WorkflowNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(
    canvas.content.edges as Edge[],
  );
  const [viewport, setViewport] = useState<Viewport>(canvas.content.viewport);
  const [backgroundColor, setBackgroundColor] = useState(
    canvas.content.backgroundColor,
  );
  const [editError, setEditError] = useState<string | null>(null);
  const nodesRef = useRef(nodes);
  const edgesRef = useRef(edges);
  const viewportRef = useRef(viewport);
  const backgroundColorRef = useRef(backgroundColor);
  const {
    screenToFlowPosition,
    getViewport,
    setViewport: moveViewport,
  } = useReactFlow<WorkflowNode, Edge>();
  nodesRef.current = nodes;
  edgesRef.current = edges;
  viewportRef.current = viewport;
  backgroundColorRef.current = backgroundColor;
  const updateNodeData = useCallback(
    (nodeId: string, patch: Partial<WorkflowNodeData>) => {
      const next = nodesRef.current.map((node) =>
        node.id === nodeId &&
        Object.entries(patch).some(([key, value]) => node.data[key] !== value)
          ? {
              ...node,
              ...(patch.aspectRatio &&
              (node.type === "image-generator" ||
                node.type === "video-generator")
                ? node.type === "video-generator"
                  ? getVideoDisplayDimensions(patch.aspectRatio)
                  : getImageDisplayDimensions(patch.aspectRatio)
                : {}),
              data: { ...node.data, ...patch },
            }
          : node,
      );
      nodesRef.current = next;
      setNodes(next);
    },
    [setNodes],
  );

  const imageForNode = useCallback((node: WorkflowNode): ImageReference[] => {
    if (node.type === "image-input") {
      return typeof node.data.assetId === "string"
        ? [
            {
              assetId: node.data.assetId,
              ...(node.data.imageUrl ? { imageUrl: node.data.imageUrl } : {}),
              label: node.data.fileName ?? "图片素材",
            },
          ]
        : [];
    }
    if (node.type === "image-generator") {
      const output = node.data.outputs?.find(
        (item) => item.id === node.data.currentOutputId,
      );
      return output
        ? [
            {
              assetId: output.assetId,
              ...(output.imageUrl ? { imageUrl: output.imageUrl } : {}),
              label: "生成结果",
            },
          ]
        : [];
    }
    return [];
  }, []);

  const resolveIncomingImages = useCallback(
    (nodeId: string) => {
      const incomingIds = edges
        .filter((edge) => edge.target === nodeId)
        .map((edge) => edge.source);
      return incomingIds.flatMap((id) => {
        const node = nodes.find((item) => item.id === id);
        return node ? imageForNode(node) : [];
      });
    },
    [nodes, edges, imageForNode],
  );

  const availableImages = useMemo(
    () =>
      Array.from(
        new Map(
          nodes
            .flatMap((node): ImageReference[] =>
              node.type === "image-generator"
                ? (node.data.outputs ?? []).map((output, index) => ({
                    assetId: output.assetId,
                    ...(output.imageUrl ? { imageUrl: output.imageUrl } : {}),
                    label: `生成结果 ${index + 1}`,
                  }))
                : imageForNode(node),
            )
            .map((image) => [image.assetId, image]),
        ).values(),
      ),
    [nodes, imageForNode],
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (
        !isValidWorkflowConnection(
          nodesRef.current,
          edgesRef.current,
          connection,
        )
      )
        return;
      setEdges((current) => addEdge(connection, current));
    },
    [setEdges],
  );

  const addNode = useCallback(
    (type: WorkflowNodeType) => {
      if (nodesRef.current.length >= 500) {
        setEditError("画布已达到 500 个节点，请先删除部分节点。");
        return null;
      }
      setEditError(null);
      const x = (window.innerWidth - rightInset) / 2 - 140;
      const y = 160;
      const position = screenToFlowPosition({ x, y });
      while (
        nodesRef.current.some(
          (node) =>
            Math.abs(node.position.x - position.x) < 480 &&
            Math.abs(node.position.y - position.y) < 120,
        )
      ) {
        position.x += 480;
      }
      const data: WorkflowNodeData = {
        label:
          type === "image-input"
            ? "图片素材"
            : type === "image-generator"
              ? "图片生成"
              : type === "video-generator"
                ? "视频生成"
                : "图片预览",
        ...(type === "image-generator" || type === "video-generator"
          ? {
              prompt: "",
              aspectRatio: type === "video-generator" ? "16:9" : "1:1",
              outputs: [],
              status: "idle" as const,
            }
          : {}),
      };
      const next: WorkflowNode = {
        id: crypto.randomUUID(),
        type,
        position,
        data,
      };
      next.selected = true;
      const updated = [
        ...nodesRef.current.map((node) => ({ ...node, selected: false })),
        next,
      ];
      nodesRef.current = updated;
      setNodes(updated);
      const view = getViewport();
      const size =
        type === "video-generator"
          ? getVideoDisplayDimensions("16:9")
          : getImageDisplayDimensions("1:1");
      if (
        (position.x + size.width) * view.zoom + view.x >
        window.innerWidth - rightInset - 24
      ) {
        const nextView = {
          ...view,
          x:
            (window.innerWidth - rightInset) / 2 -
            (position.x + size.width / 2) * view.zoom,
        };
        viewportRef.current = nextView;
        setViewport(nextView);
        void moveViewport(nextView);
      }
      return next.id;
    },
    [screenToFlowPosition, setNodes, rightInset, getViewport, moveViewport],
  );

  const isValidConnection = useCallback((connection: Connection | Edge) => {
    return isValidWorkflowConnection(
      nodesRef.current,
      edgesRef.current,
      connection,
    );
  }, []);

  return {
    nodes,
    edges,
    viewport,
    backgroundColor,
    nodesRef,
    edgesRef,
    viewportRef,
    backgroundColorRef,
    setNodes,
    setEdges,
    setViewport,
    setBackgroundColor,
    onNodesChange,
    onEdgesChange,
    updateNodeData,
    resolveIncomingImages,
    availableImages,
    onConnect,
    addNode,
    isValidConnection,
    editError,
  };
}
export type WorkflowGraph = ReturnType<typeof useWorkflowGraph>;
