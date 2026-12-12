import { getNodeDescriptor } from "@/providers/addon-nodes";
import type { Edge } from "@xyflow/react";
import type { WorkflowNode } from "../types";

export type GraphSnapshot = { nodes: WorkflowNode[]; edges: Edge[] };
const runtimeKeys = new Set([
  "outputs",
  "currentOutputId",
  "status",
  "jobId",
  "error",
  "uploading",
  "imageUrl",
  "firstFrameUrl",
  "lastFrameUrl",
]);
const equal = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
function editable(node: WorkflowNode) {
  const runtimeFields = new Set([
    ...runtimeKeys,
    ...(node.type === "layer-frame" ? ["assetId", "compositeSignature"] : []),
    ...(node.type ? (getNodeDescriptor(node.type)?.runtimeFields ?? []) : []),
  ]);
  return {
    position: node.position,
    width: node.width,
    height: node.height,
    data: Object.fromEntries(
      Object.entries(node.data).filter(([key]) => !runtimeFields.has(key)),
    ),
  };
}
export function historyKey(graph: GraphSnapshot) {
  return JSON.stringify({
    nodes: graph.nodes.map((node) => ({ id: node.id, ...editable(node) })),
    edges: graph.edges.map(edgeFields),
  });
}
function edgeFields(edge: Edge) {
  const { id, source, target, sourceHandle, targetHandle, type } = edge;
  return { id, source, target, sourceHandle, targetHandle, type };
}
export type HistoryEntry = { before: GraphSnapshot; after: GraphSnapshot };

/** Replay only user-edited fields, preserving media and tasks that completed meanwhile. */
export function replayHistory(
  current: GraphSnapshot,
  entry: HistoryEntry,
  undo: boolean,
  runtime: Map<string, WorkflowNode>,
): GraphSnapshot {
  const from = undo ? entry.after : entry.before;
  const to = undo ? entry.before : entry.after;
  const fromNodes = new Map(from.nodes.map((node) => [node.id, node]));
  const toNodes = new Map(to.nodes.map((node) => [node.id, node]));
  const removedIds = new Set(
    from.nodes.filter((node) => !toNodes.has(node.id)).map((node) => node.id),
  );
  const nodes = current.nodes
    .filter((node) => !removedIds.has(node.id))
    .map((node) => {
      const before = fromNodes.get(node.id);
      const after = toNodes.get(node.id);
      if (!before || !after) return node;
      const a = editable(before);
      const b = editable(after);
      const data = { ...node.data };
      for (const key of new Set([
        ...Object.keys(a.data),
        ...Object.keys(b.data),
      ])) {
        if (equal(a.data[key], b.data[key])) continue;
        if (b.data[key] === undefined) delete data[key];
        else data[key] = b.data[key];
        if (key === "assetId") data.imageUrl = undefined;
        if (key === "firstFrameAssetId") data.firstFrameUrl = undefined;
        if (key === "lastFrameAssetId") data.lastFrameUrl = undefined;
      }
      return {
        ...node,
        data,
        ...(!equal(a.position, b.position) ? { position: b.position } : {}),
        ...(!equal(a.width, b.width) ? { width: b.width } : {}),
        ...(!equal(a.height, b.height) ? { height: b.height } : {}),
      };
    });
  for (const node of to.nodes) {
    if (fromNodes.has(node.id) || nodes.some((item) => item.id === node.id))
      continue;
    const latest = runtime.get(node.id);
    nodes.push({
      ...(latest ?? node),
      ...editable(node),
      data: { ...(latest ?? node).data, ...editable(node).data },
    } as WorkflowNode);
  }
  const fromEdges = new Map(from.edges.map((edge) => [edge.id, edge]));
  const toEdges = new Map(to.edges.map((edge) => [edge.id, edge]));
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = current.edges.filter(
    (edge) =>
      !(fromEdges.has(edge.id) && !toEdges.has(edge.id)) &&
      nodeIds.has(edge.source) &&
      nodeIds.has(edge.target),
  );
  for (const edge of to.edges) {
    if (
      !fromEdges.has(edge.id) &&
      !edges.some((item) => item.id === edge.id) &&
      nodeIds.has(edge.source) &&
      nodeIds.has(edge.target)
    )
      edges.push(edge);
  }
  return { nodes, edges };
}

export function duplicateSelection(graph: GraphSnapshot): GraphSnapshot {
  const selected = graph.nodes.filter(
    (node) =>
      node.selected &&
      !node.data.uploading &&
      (node.type !== "layer-frame" || node.data.status === "succeeded"),
  );
  if (!selected.length || graph.nodes.length + selected.length > 500)
    return graph;
  const internalEdges = graph.edges.filter(
    (edge) =>
      selected.some((node) => node.id === edge.source) &&
      selected.some((node) => node.id === edge.target),
  );
  if (graph.edges.length + internalEdges.length > 2000) return graph;
  const ids = new Map(selected.map((node) => [node.id, crypto.randomUUID()]));
  const edgeIds = new Map(
    internalEdges.map((edge) => [edge.id, crypto.randomUUID()]),
  );
  const clones = selected.map((node) => {
    const readyFrame =
      node.type === "layer-frame" && node.data.status === "succeeded";
    const data: Record<string, unknown> = {
      ...node.data,
      status: readyFrame ? "succeeded" : "idle",
      jobId: undefined,
      error: undefined,
      uploading: undefined,
      origin: undefined,
      originRunId: undefined,
    };
    for (const field of [
      "referenceImageOrder",
      "referenceTextOrder",
    ] as const) {
      if (!node.data[field]) continue;
      data[field] = node.data[field].flatMap((key) => {
        if (
          field === "referenceImageOrder" &&
          (key === "slot:first" || key === "slot:last")
        )
          return [key];
        const newId = key.startsWith("edge:")
          ? edgeIds.get(key.slice(5))
          : undefined;
        return newId ? [`edge:${newId}`] : [];
      });
    }
    if (readyFrame) {
      data.imageAction = undefined;
      data.originJobId = undefined;
      data.layers = node.data.layers?.map((layer) => ({
        ...layer,
        id: crypto.randomUUID(),
      }));
    }
    const descriptor = node.type ? getNodeDescriptor(node.type) : undefined;
    for (const field of [
      descriptor?.pendingField,
      descriptor?.idempotencyField,
    ])
      if (field) data[field] = undefined;
    return {
      ...node,
      id: ids.get(node.id) as string,
      selected: true,
      position: { x: node.position.x + 20, y: node.position.y + 20 },
      data: data as WorkflowNode["data"],
    } as WorkflowNode;
  });
  return {
    nodes: [
      ...graph.nodes.map((node) => ({ ...node, selected: false })),
      ...clones,
    ],
    edges: [
      ...graph.edges,
      ...internalEdges.map((edge) => ({
        ...edge,
        id: edgeIds.get(edge.id) as string,
        source: ids.get(edge.source) as string,
        target: ids.get(edge.target) as string,
        selected: false,
      })),
    ],
  };
}
