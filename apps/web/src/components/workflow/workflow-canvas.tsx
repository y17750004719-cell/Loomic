"use client";
import { CanvasBottomBarControls } from "@/components/canvas-bottom-bar";
import { CanvasEmptyHint } from "@/components/canvas-empty-hint";
import {
  type CanvasTool,
  CanvasToolbar,
} from "@/components/canvas/canvas-toolbar";
import { useBreakpoint } from "@/hooks/use-breakpoint";
import {
  type Edge,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewport,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useJobPolling } from "./hooks/use-job-polling";
import { useNodeExecution } from "./hooks/use-node-execution";
import { useWorkflowGraph } from "./hooks/use-workflow-graph";
import { useWorkflowHistory } from "./hooks/use-workflow-history";
import { useWorkflowMedia } from "./hooks/use-workflow-media";
import { useWorkflowPersistence } from "./hooks/use-workflow-persistence";
import { useWorkflowRecovery } from "./hooks/use-workflow-recovery";
import { useWorkflowUpload } from "./hooks/use-workflow-upload";
import type {
  WorkflowCanvasContextValue,
  WorkflowCanvasProps,
  WorkflowNode,
} from "./types";
import {
  getWorkflowImageItems,
  selectedWorkflowImageIds,
} from "./utils/canvas-images";
import { nodeTypes } from "./utils/node-registry";
import { WorkflowCanvasContext } from "./workflow-context";
import { WorkflowWorkspaceChrome } from "./workflow-workspace-chrome";

function WorkflowCanvasEditor(props: WorkflowCanvasProps) {
  const { canvas, accessToken, imageModels, videoModels = [] } = props;
  const breakpoint = useBreakpoint();
  const [chatOpen, setChatOpen] = useState(
    () => typeof window === "undefined" || window.innerWidth >= 1024,
  );
  const [sidebarWidth, setSidebarWidth] = useState(400);
  const [activeTool, setActiveTool] = useState<CanvasTool>("selection");
  const rightInset = breakpoint === "desktop" && chatOpen ? sidebarWidth : 0;
  const graph = useWorkflowGraph(canvas, rightInset);
  const {
    nodes,
    edges,
    onNodesChange,
    onEdgesChange,
    onConnect,
    setViewport,
    backgroundColor,
    setBackgroundColor,
    isValidConnection,
    addNode,
    availableImages,
    updateNodeData,
    resolveIncomingImages,
  } = graph;
  const history = useWorkflowHistory(graph);
  const { persistNow, syncRemote, flush, saveError, saveState } =
    useWorkflowPersistence(props, graph, history.acceptExternal);
  const { loadOutputMedia, selectOutput } = useWorkflowMedia(
    accessToken,
    graph,
  );
  const { useExistingImage, uploadImage } = useWorkflowUpload(props, graph);
  const runNode = useNodeExecution(props, graph, persistNow);
  useWorkflowRecovery(props, graph);
  useJobPolling(accessToken, graph, loadOutputMedia);
  const { fitView, zoomTo } = useReactFlow<WorkflowNode, Edge>();
  const { zoom } = useViewport();
  const images = useMemo(() => getWorkflowImageItems(nodes), [nodes]);
  const selectedImageIds = useMemo(
    () => selectedWorkflowImageIds(nodes, edges),
    [nodes, edges],
  );
  const onToolChange = useCallback(
    (tool: CanvasTool) => {
      if (tool === "image") {
        addNode("image-input");
        setActiveTool("selection");
      } else setActiveTool(tool);
    },
    [addNode],
  );
  useEffect(() => {
    const handleToolKey = (event: KeyboardEvent) => {
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        (event.target instanceof Element &&
          event.target.closest(
            "input, textarea, select, [contenteditable=true], [role=dialog]",
          ))
      )
        return;
      const tool =
        event.key.toLowerCase() === "h"
          ? "hand"
          : event.key.toLowerCase() === "v"
            ? "selection"
            : event.key === "9"
              ? "image"
              : null;
      if (tool) {
        event.preventDefault();
        onToolChange(tool);
      }
    };
    window.addEventListener("keydown", handleToolKey);
    return () => window.removeEventListener("keydown", handleToolKey);
  }, [onToolChange]);
  const importImage = useCallback(
    (file: File) => {
      const nodeId = addNode("image-input");
      if (nodeId) void uploadImage(nodeId, file);
    },
    [addNode, uploadImage],
  );
  const [windowSize, setWindowSize] = useState({ width: 1440, height: 900 });
  useEffect(() => {
    const resize = () =>
      setWindowSize({ width: window.innerWidth, height: window.innerHeight });
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const viewportBounds = useMemo(
    () => ({
      left: 0,
      top: 0,
      right: windowSize.width - rightInset,
      bottom: windowSize.height,
    }),
    [windowSize, rightInset],
  );
  const fitViewOptions = {
    padding: {
      top: "64px" as const,
      bottom: "96px" as const,
      left: "32px" as const,
      right: `${rightInset + 32}px` as `${number}px`,
    },
  };
  const contextValue = useMemo<WorkflowCanvasContextValue>(
    () => ({
      imageModels,
      videoModels,
      availableImages,
      useExistingImage,
      uploadImage,
      updateNodeData,
      resolveIncomingImages,
      runNode,
      selectOutput,
      viewportBounds,
      overlayBlocked: chatOpen && breakpoint !== "desktop",
    }),
    [
      imageModels,
      videoModels,
      availableImages,
      useExistingImage,
      uploadImage,
      updateNodeData,
      resolveIncomingImages,
      runNode,
      selectOutput,
      viewportBounds,
      chatOpen,
      breakpoint,
    ],
  );
  return (
    <WorkflowCanvasContext.Provider value={contextValue}>
      <div className="relative flex h-full min-h-0 w-full overflow-hidden bg-background">
        <ReactFlow<WorkflowNode, Edge>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onMoveEnd={(_, nextViewport) => setViewport(nextViewport)}
          isValidConnection={isValidConnection}
          deleteKeyCode={["Backspace", "Delete"]}
          defaultViewport={canvas.content.viewport}
          panOnDrag={activeTool === "hand" ? true : [1, 2]}
          selectionOnDrag={activeTool === "selection"}
          nodesDraggable={activeTool !== "hand"}
          nodesConnectable={activeTool !== "hand"}
          fitView={nodes.length === 0}
          minZoom={0.2}
          maxZoom={2}
          className="workflow-flow"
          style={{
            backgroundColor: backgroundColor ?? "var(--background)",
          }}
        />
        <div
          className="workflow-bottom-controls pointer-events-none absolute inset-0 z-20"
          style={{ right: rightInset }}
        >
          <div className="pointer-events-auto">
            {/* shortcut: layers/files stay disabled until their workflow panels are implemented. */}
            <CanvasBottomBarControls
              zoom={zoom}
              backgroundColor={backgroundColor ?? "#FFFFFF"}
              onZoomChange={(value) => void zoomTo(value)}
              onFitAll={() => void fitView(fitViewOptions)}
              onBackgroundColorChange={setBackgroundColor}
              minZoom={0.2}
              maxZoom={2}
            />
          </div>
        </div>
        <WorkflowWorkspaceChrome
          props={props}
          actions={{
            undo: history.undo,
            redo: history.redo,
            duplicate: history.duplicate,
            canUndo: history.canUndo,
            canRedo: history.canRedo,
            importImage,
            fitAll: () => void fitView(fitViewOptions),
            save: persistNow,
            saveState,
            addPreview: () => addNode("image-preview"),
          }}
          chatOpen={chatOpen}
          setChatOpen={setChatOpen}
          onWidthChange={setSidebarWidth}
          images={images}
          selectedImageIds={selectedImageIds}
          flush={flush}
          syncRemote={syncRemote}
        />
        <CanvasToolbar
          workflow
          activeTool={activeTool}
          onToolChange={onToolChange}
          onCreateImage={() => {
            addNode("image-generator");
            setActiveTool("selection");
          }}
          onCreateVideo={() => {
            addNode("video-generator");
            setActiveTool("selection");
          }}
          imageActive={nodes.some(
            (node) => node.selected && node.type === "image-generator",
          )}
          videoActive={nodes.some(
            (node) => node.selected && node.type === "video-generator",
          )}
          chatOpen={chatOpen && breakpoint === "desktop"}
          sidebarWidth={sidebarWidth}
        />
        <CanvasEmptyHint
          empty={nodes.length === 0}
          onOpenChat={() => setChatOpen(true)}
        />
        {(saveError || graph.editError) && (
          <p
            role="alert"
            className="absolute left-3 top-14 z-20 max-w-sm rounded-xl border border-destructive bg-card p-3 text-xs text-destructive"
          >
            {saveError || graph.editError}
          </p>
        )}
      </div>
    </WorkflowCanvasContext.Provider>
  );
}

export function WorkflowCanvasView(props: WorkflowCanvasProps) {
  return (
    <ReactFlowProvider>
      <WorkflowCanvasEditor {...props} />
    </ReactFlowProvider>
  );
}
