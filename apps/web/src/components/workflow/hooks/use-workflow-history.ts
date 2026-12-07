import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WorkflowNode } from "../types";
import { hasOpenDialog } from "../utils/dialog-shortcuts";
import {
  type GraphSnapshot,
  type HistoryEntry,
  duplicateSelection,
  historyKey,
  replayHistory,
} from "../utils/history";
import type { WorkflowGraph } from "./use-workflow-graph";

function collectLayerHistoryAssets(entries: HistoryEntry[]) {
  const ids = new Set<string>();
  for (const { before, after } of entries)
    for (const { nodes } of [before, after])
      for (const node of nodes)
        if (node.type === "layer-frame")
          for (const layer of node.data.layers ?? []) ids.add(layer.assetId);
  return [...ids].sort();
}

export function useWorkflowHistory(graph: WorkflowGraph) {
  const { nodes, edges, nodesRef, edgesRef, setNodes, setEdges } = graph;
  const baseline = useRef<GraphSnapshot>({ nodes, edges });
  const past = useRef<HistoryEntry[]>([]);
  const future = useRef<HistoryEntry[]>([]);
  const runtime = useRef(new Map<string, WorkflowNode>());
  const [revision, refresh] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Revision tracks changes to the history refs.
  const layerHistoryAssetIds = useMemo(
    () => collectLayerHistoryAssets([...past.current, ...future.current]),
    [revision],
  );
  for (const node of nodes) runtime.current.set(node.id, node);
  const current = useCallback(
    () => ({ nodes: nodesRef.current, edges: edgesRef.current }),
    [nodesRef, edgesRef],
  );
  const commit = useCallback(() => {
    const next = current();
    if (historyKey(next) === historyKey(baseline.current)) return;
    past.current = [
      ...past.current,
      { before: baseline.current, after: next },
    ].slice(-50);
    future.current = [];
    baseline.current = next;
    refresh((value) => value + 1);
  }, [current]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Edge edits must also restart the history debounce.
  useEffect(() => {
    if (nodes.some((node) => node.dragging || node.resizing)) return;
    const timer = window.setTimeout(commit, 500);
    return () => window.clearTimeout(timer);
  }, [nodes, edges, commit]);
  const acceptExternal = useCallback(
    (next: GraphSnapshot) => {
      commit();
      baseline.current = next;
    },
    [commit],
  );
  const replace = useCallback(
    (next: GraphSnapshot) => {
      baseline.current = next;
      nodesRef.current = next.nodes;
      edgesRef.current = next.edges;
      setNodes(next.nodes);
      setEdges(next.edges);
      refresh((value) => value + 1);
    },
    [nodesRef, edgesRef, setNodes, setEdges],
  );
  const undo = useCallback(() => {
    commit();
    const entry = past.current.pop();
    if (!entry) return;
    future.current.push(entry);
    replace(replayHistory(current(), entry, true, runtime.current));
  }, [commit, current, replace]);
  const redo = useCallback(() => {
    commit();
    const entry = future.current.pop();
    if (!entry) return;
    past.current.push(entry);
    replace(replayHistory(current(), entry, false, runtime.current));
  }, [commit, current, replace]);
  const duplicate = useCallback(() => {
    commit();
    const next = duplicateSelection(current());
    nodesRef.current = next.nodes;
    edgesRef.current = next.edges;
    setNodes(next.nodes);
    setEdges(next.edges);
    commit();
  }, [commit, current, nodesRef, edgesRef, setNodes, setEdges]);
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (
        hasOpenDialog(target) ||
        target?.closest("input, textarea, select, [contenteditable=true]") ||
        !(event.metaKey || event.ctrlKey) ||
        event.altKey
      )
        return;
      if (event.key.toLowerCase() === "z") {
        event.preventDefault();
        event.shiftKey ? redo() : undo();
      }
      if (event.key.toLowerCase() === "d") {
        event.preventDefault();
        duplicate();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [undo, redo, duplicate]);
  return {
    commit,
    layerHistoryAssetIds,
    undo,
    redo,
    duplicate,
    acceptExternal,
    canUndo:
      past.current.length > 0 ||
      historyKey({ nodes, edges }) !== historyKey(baseline.current),
    canRedo: future.current.length > 0,
  };
}
