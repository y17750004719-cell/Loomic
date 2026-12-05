import { assetPreviewUrl } from "@/lib/local-media-url";
import { getImageDisplayDimensions } from "@/lib/media-display-dimensions";
import { getVideoDisplayDimensions } from "@/lib/media-display-dimensions";
import {
  addonNodes,
  getAddonNode,
  nodeDescriptors,
} from "@/providers/addon-nodes";
import {
  type WorkflowCanvasDetail,
  computeLayerCompositionSignature,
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

export const groupedImageHandle = "__canvas_image_input__";

export function connectWorkflowImageReference(
  nodes: WorkflowNode[],
  edges: Edge[],
  source: string,
  target: string,
  portId: string,
): Edge[] | undefined {
  const otherEdges = edges.filter(
    (edge) => edge.target !== target || edge.targetHandle !== portId,
  );
  const connection = {
    source,
    target,
    sourceHandle: "image",
    targetHandle: portId,
  };
  if (
    !isValidWorkflowConnection(nodes, otherEdges, connection, nodeDescriptors)
  ) {
    return undefined;
  }
  return addEdge(connection, otherEdges);
}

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
    if (
      node.type === "image-input" ||
      (node.type === "layer-frame" &&
        computeLayerCompositionSignature(node.data) !== "empty")
    ) {
      return typeof node.data.assetId === "string"
        ? [
            {
              assetId: node.data.assetId,
              imageUrl: assetPreviewUrl(node.data.assetId, 256),
              label: node.data.fileName ?? node.data.label ?? "图片素材",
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
            imageUrl: assetPreviewUrl(output.assetId, 256),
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
                    ...(output.mimeType.startsWith("image/") && {
                      imageUrl: assetPreviewUrl(output.assetId, 256),
                    }),
                    label: `生成结果 ${index + 1}`,
                  }))
                : imageForNode(node),
            )
            .map((image) => [image.assetId, image]),
        ).values(),
      ),
    [nodes, imageForNode],
  );

  const [pendingImageConnection, setPendingImageConnection] =
    useState<Connection | null>(null);
  const imageConnectionTargets = useCallback(
    (connection: Connection | Edge) => {
      const target = nodesRef.current.find(
        (node) => node.id === connection.target,
      );
      const addon = target?.type ? getAddonNode(target.type) : undefined;
      if (!target || addon?.canvasFrame !== "generation") return [];
      const descriptor = addon.descriptor;
      const ports =
        descriptor?.getPorts?.({ type: addon.type, data: target.data }) ??
        descriptor?.ports;
      return (ports ?? [])
        .filter(
          (port) =>
            port.kind === "image" &&
            isValidWorkflowConnection(
              nodesRef.current,
              edgesRef.current,
              { ...connection, targetHandle: port.input },
              nodeDescriptors,
            ),
        )
        .map((port) => port.input);
    },
    [],
  );
  const isValidConnection = useCallback(
    (connection: Connection | Edge) => {
      if (connection.targetHandle === groupedImageHandle) {
        return imageConnectionTargets(connection).length > 0;
      }
      return isValidWorkflowConnection(
        nodesRef.current,
        edgesRef.current,
        connection,
        nodeDescriptors,
      );
    },
    [imageConnectionTargets],
  );
  const addConnection = useCallback(
    (connection: Connection) => {
      setEdges((current) =>
        isValidWorkflowConnection(
          nodesRef.current,
          current,
          connection,
          nodeDescriptors,
        )
          ? addEdge(connection, current)
          : current,
      );
    },
    [setEdges],
  );
  const onConnect = useCallback(
    (connection: Connection) => {
      setPendingImageConnection(null);
      if (connection.targetHandle !== groupedImageHandle) {
        addConnection(connection);
        return;
      }
      const [first, second] = imageConnectionTargets(connection);
      if (second) {
        setNodes((current) =>
          current.map((node) => ({
            ...node,
            selected: node.id === connection.target,
          })),
        );
        setPendingImageConnection(connection);
      } else if (first) {
        addConnection({ ...connection, targetHandle: first });
      }
    },
    [addConnection, imageConnectionTargets, setNodes],
  );
  const finishImageConnection = useCallback(
    (portId?: string) => {
      if (
        pendingImageConnection &&
        portId &&
        imageConnectionTargets(pendingImageConnection).includes(portId)
      ) {
        addConnection({ ...pendingImageConnection, targetHandle: portId });
      }
      setPendingImageConnection(null);
    },
    [addConnection, imageConnectionTargets, pendingImageConnection],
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
    imageConnection: pendingImageConnection
      ? {
          nodeId: pendingImageConnection.target,
          ports: imageConnectionTargets(pendingImageConnection),
          finish: finishImageConnection,
        }
      : null,
    addNode,
    isValidConnection,
    editError,
    setEditError,
  };
}
export type WorkflowGraph = ReturnType<typeof useWorkflowGraph>;
