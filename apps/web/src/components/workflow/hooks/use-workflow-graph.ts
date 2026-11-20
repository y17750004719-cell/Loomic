import { getImageDisplayDimensions } from "@/lib/media-display-dimensions";
import { getVideoDisplayDimensions } from "@/lib/media-display-dimensions";
import { addonNodes, nodeDescriptors } from "@/providers/addon-nodes";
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
import { constrainGenerationDimensions } from "../utils/generation-dimensions";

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
  const [nodeState, setNodes, onNodesChange] =
    useNodesState<WorkflowNode>(initialNodes);
  const nodes = useMemo(
    () => nodeState.map(constrainGenerationDimensions),
    [nodeState],
  );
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
          ? constrainGenerationDimensions({
              ...node,
              data: { ...node.data, ...patch },
            })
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
    const output = node.data.outputs?.find(
      (item) => item.id === node.data.currentOutputId,
    );
    return output?.mimeType.startsWith("image/")
      ? [
          {
            assetId: output.assetId,
            ...(output.imageUrl ? { imageUrl: output.imageUrl } : {}),
            label: "生成结果",
          },
        ]
      : [];
  }, []);

  const resolveIncomingImages = (nodeId: string) => {
    const incomingIds = edgesRef.current
      .filter((edge) => edge.target === nodeId)
      .map((edge) => edge.source);
    return incomingIds.flatMap((id) => {
      const node = nodesRef.current.find((item) => item.id === id);
      return node ? imageForNode(node) : [];
    });
  };

  const availableImages = useMemo(
    () =>
      Array.from(
        new Map(
          nodes
            .flatMap((node): ImageReference[] =>
              node.data.outputs
                ? node.data.outputs.map((output, index) => ({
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

  const isValidConnection = useCallback((connection: Connection | Edge) => {
    if (
      !isValidWorkflowConnection(
        nodesRef.current,
        edgesRef.current,
        connection,
        nodeDescriptors,
      )
    )
      return false;
    return true;
  }, []);

  const onConnect = useCallback(
    (connection: Connection) => {
      if (isValidConnection(connection))
        setEdges((current) => addEdge(connection, current));
    },
    [setEdges, isValidConnection],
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
      const data: WorkflowNodeData = addonNodes
        .find((n) => n.type === type)
        ?.initialData() ?? {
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
              ...(type === "image-generator" ? { aspectRatio: "1:1" } : {}),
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
