import {
  thumbnailAssetId,
  useWorkflowThumbnail,
} from "@/hooks/use-workflow-thumbnail";
import { sanitizeErrorMessage } from "@/lib/error-message";
import { fetchWorkflowCanvas, saveWorkflowCanvas } from "@/lib/server-api";
import {
  type WorkflowActionSource,
  type WorkflowActions,
  normalizeWorkflowActions,
  workflowActionsSchema,
} from "@loomic/shared";
import type { Edge } from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WorkflowCanvasProps } from "../types";
import type { GraphSnapshot } from "../utils/history";
import type { ImageAction } from "../utils/image-action";
import { serializeGraph } from "../utils/serialization";
import {
  mergeWorkflowRemote,
  reconcileWorkflowNodes,
  stableKey,
  workflowContentKey,
} from "../utils/sync";
import type { WorkflowGraph } from "./use-workflow-graph";

export function useWorkflowPersistence(
  {
    canvas,
    accessToken,
    beforeLeaveRef,
  }: Pick<WorkflowCanvasProps, "canvas" | "accessToken" | "beforeLeaveRef">,
  graph: WorkflowGraph,
  acceptExternal?: (snapshot: GraphSnapshot) => void,
) {
  const {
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
  } = graph;
  const [actions, setActionsState] = useState(() =>
    normalizeWorkflowActions(canvas.content.actions),
  );
  const actionsRef = useRef(actions);
  const setActions = useCallback((value: WorkflowActions | undefined) => {
    const normalized = normalizeWorkflowActions(value);
    actionsRef.current = normalized;
    setActionsState(normalized);
  }, []);
  const snapshotKey = useMemo(
    () =>
      workflowContentKey(
        serializeGraph(nodes, edges, viewport, backgroundColor, actions),
      ),
    [nodes, edges, viewport, backgroundColor, actions],
  );
  const [savedSnapshot, setSavedSnapshot] = useState(snapshotKey);
  const [pendingSaves, setPendingSaves] = useState(0);
  const [saveError, setSaveError] = useState<string | null>(null);
  const dirty = snapshotKey !== savedSnapshot;
  const saveState = saveError
    ? "error"
    : pendingSaves
      ? "saving"
      : dirty
        ? "dirty"
        : "saved";
  const baseRef = useRef(canvas.content);
  const versionRef = useRef(canvas.version);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const snapshot = useCallback(
    () =>
      serializeGraph(
        nodesRef.current,
        edgesRef.current,
        viewportRef.current,
        backgroundColorRef.current,
        actionsRef.current,
      ),
    [nodesRef, edgesRef, viewportRef, backgroundColorRef],
  );
  const generateThumbnail = useWorkflowThumbnail(
    canvas.projectId,
    accessToken,
    nodes,
  );
  const sync = useCallback(
    async (pending?: { actions: WorkflowActions | undefined }) => {
      const { canvas: remote } = await fetchWorkflowCanvas(
        accessToken,
        canvas.id,
      );
      if (!mounted.current || remote.version <= versionRef.current) return;
      const content = mergeWorkflowRemote(
        baseRef.current,
        pending ? { ...snapshot(), actions: pending.actions } : snapshot(),
        remote.content,
      );
      if (
        pending &&
        stableKey(normalizeWorkflowActions(content.actions)) !==
          stableKey(pending.actions)
      )
        throw new Error("画布工具来源已被其他操作修改，请核对冲突后重试。");
      const nextNodes = reconcileWorkflowNodes(content.nodes, nodesRef.current);
      const nextEdges = content.edges as Edge[];
      acceptExternal?.({ nodes: nextNodes, edges: nextEdges });
      nodesRef.current = nextNodes;
      edgesRef.current = nextEdges;
      viewportRef.current = content.viewport;
      backgroundColorRef.current = content.backgroundColor;
      setNodes(nextNodes);
      setEdges(nextEdges);
      setViewport(content.viewport);
      setBackgroundColor(content.backgroundColor);
      if (
        !pending &&
        stableKey(content.actions) !== stableKey(actionsRef.current)
      )
        setActions(content.actions);
      baseRef.current = remote.content;
      versionRef.current = remote.version;
      setSavedSnapshot(workflowContentKey(remote.content));
    },
    [
      accessToken,
      canvas.id,
      snapshot,
      acceptExternal,
      nodesRef,
      edgesRef,
      viewportRef,
      backgroundColorRef,
      setNodes,
      setEdges,
      setViewport,
      setBackgroundColor,
      setActions,
    ],
  );
  const enqueue = useCallback((operation: () => Promise<void>) => {
    setPendingSaves((count) => count + 1);
    setSaveError(null);
    const next = queue.current
      .catch(() => undefined)
      .then(operation)
      .catch((error) => {
        if (mounted.current)
          setSaveError(
            sanitizeErrorMessage(
              error,
              "保存失败，请重试；如有版本冲突，请保留当前页面。",
            ),
          );
        throw error;
      })
      .finally(() => {
        if (mounted.current) setPendingSaves((count) => count - 1);
      });
    queue.current = next;
    return next;
  }, []);
  const persistContent = useCallback(
    (
      change?: {
        action: ImageAction;
        source: WorkflowActionSource | undefined;
      },
      skipUnchanged = false,
    ) =>
      enqueue(async () => {
        const pending = change && {
          actions: normalizeWorkflowActions(
            workflowActionsSchema.parse({
              ...actionsRef.current,
              [change.action]: change.source,
            }),
          ),
        };
        for (let attempt = 0; attempt < 2; attempt++) {
          const current = snapshot();
          const content = pending
            ? { ...current, actions: pending.actions }
            : current;
          if (
            skipUnchanged &&
            workflowContentKey(content) === workflowContentKey(baseRef.current)
          )
            return;
          try {
            const result = await saveWorkflowCanvas(
              accessToken,
              canvas.id,
              content,
              versionRef.current,
            );
            versionRef.current = result.version;
            baseRef.current = content;
            if (mounted.current) {
              setSavedSnapshot(workflowContentKey(content));
              if (pending) setActions(pending.actions);
            }
            return;
          } catch (error) {
            if (
              attempt ||
              !(
                error &&
                typeof error === "object" &&
                "code" in error &&
                error.code === "canvas_version_conflict"
              )
            )
              throw error;
            await sync(pending);
          }
        }
      }),
    [enqueue, snapshot, accessToken, canvas.id, sync, setActions],
  );
  const saveActions = useCallback(
    (action: ImageAction, source: WorkflowActionSource | undefined) =>
      persistContent({ action, source }),
    [persistContent],
  );
  const persistNow = useCallback(async () => {
    await persistContent();
    await generateThumbnail(thumbnailAssetId(snapshot().nodes));
  }, [persistContent, generateThumbnail, snapshot]);
  const syncRemote = useCallback(() => enqueue(sync), [enqueue, sync]);
  const flush = useCallback(async () => {
    if (nodesRef.current.some((node) => node.data.uploading)) {
      const message = "图片正在上传，请等待上传完成后继续。";
      setSaveError(message);
      throw new Error(message);
    }
    await persistNow();
  }, [nodesRef, persistNow]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Every persistent edit restarts the existing debounce.
  useEffect(() => {
    if (!dirty) return;
    const timer = window.setTimeout(
      () => void persistContent(undefined, true).catch(() => undefined),
      1500,
    );
    return () => window.clearTimeout(timer);
  }, [snapshotKey, dirty, persistContent]);
  useEffect(() => {
    if (beforeLeaveRef) beforeLeaveRef.current = flush;
    return () => {
      if (beforeLeaveRef) beforeLeaveRef.current = null;
    };
  }, [beforeLeaveRef, flush]);
  useEffect(() => {
    if (!dirty && !nodes.some((node) => node.data.uploading)) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty, nodes]);
  return {
    persistNow,
    syncRemote,
    flush,
    saveError,
    saveState,
    actions,
    saveActions,
  };
}
