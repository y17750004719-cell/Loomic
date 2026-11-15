"use client";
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
  SelectionMode,
  useReactFlow,
} from "@xyflow/react";
import { useReducedMotion } from "framer-motion";
import { ImageUp, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEdgeBoxSelection } from "./hooks/use-edge-box-selection";
import { useJobPolling } from "./hooks/use-job-polling";
import { useNodeExecution } from "./hooks/use-node-execution";
import { useWorkflowGraph } from "./hooks/use-workflow-graph";
import { useWorkflowHistory } from "./hooks/use-workflow-history";
import { useWorkflowMedia } from "./hooks/use-workflow-media";
import { useWorkflowPersistence } from "./hooks/use-workflow-persistence";
import { useWorkflowRecovery } from "./hooks/use-workflow-recovery";
import { useWorkflowUpload } from "./hooks/use-workflow-upload";
import { useWorkflowViewportMotion } from "./hooks/use-workflow-viewport-motion";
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
import { WorkflowEdgeDeleteButton } from "./workflow-edge";
import { WorkflowViewportControls } from "./workflow-viewport-controls";
import { WorkflowWorkspaceChrome } from "./workflow-workspace-chrome";

const MAX_IMAGE_FILE_SIZE = 10 * 1024 * 1024;

function WorkflowCanvasEditor(props: WorkflowCanvasProps) {
  const { canvas, accessToken, imageModels, videoModels = [] } = props;
  const breakpoint = useBreakpoint();
  const reducedMotion = useReducedMotion();
  const [chatOpen, setChatOpen] = useState(
    () => typeof window === "undefined" || window.innerWidth >= 1024,
  );
  const [sidebarWidth, setSidebarWidth] = useState(400);
  const [activeTool, setActiveTool] =
    useState<Exclude<CanvasTool, "image">>("selection");
  const imageInputRef = useRef<HTMLInputElement>(null);
  const canvasPasteTargetRef = useRef<HTMLElement>(null);
  const [imageImportError, setImageImportError] = useState<string | null>(null);
  const [referenceSelectionNodeId, setReferenceSelectionNodeId] = useState<
    string | null
  >(null);
  const [edgeCut, setEdgeCut] = useState<{
    id: string;
    position: { x: number; y: number };
  } | null>(null);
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
  const viewportMotion = useWorkflowViewportMotion(
    canvasPasteTargetRef,
    reducedMotion,
    setViewport,
  );
  useEdgeBoxSelection(graph.setEdges);
  const history = useWorkflowHistory(graph);
  const { persistNow, syncRemote, flush, saveError, saveState } =
    useWorkflowPersistence(props, graph, history.acceptExternal);
  const { loadOutputMedia, selectOutput } = useWorkflowMedia(
    accessToken,
    graph,
  );
  const { uploadImage } = useWorkflowUpload(props, graph);
  const runNode = useNodeExecution(props, graph, persistNow);
  useWorkflowRecovery(props, graph);
  useJobPolling(accessToken, graph, loadOutputMedia);
  const { fitView, screenToFlowPosition } = useReactFlow<WorkflowNode, Edge>();
  const images = useMemo(() => getWorkflowImageItems(nodes), [nodes]);
  const selectedImageIds = useMemo(
    () => selectedWorkflowImageIds(nodes, edges),
    [nodes, edges],
  );
  const startImageSelection = useCallback((nodeId: string) => {
    setReferenceSelectionNodeId(nodeId);
  }, []);
  const handleCanvasNodeClick = useCallback(
    (_event: React.MouseEvent, clickedNode: WorkflowNode) => {
      setEdgeCut(null);
      if (!referenceSelectionNodeId) return;
      const sourceNode =
        clickedNode.type === "image-preview"
          ? nodes.find(
              (node) =>
                node.id ===
                edges.find((edge) => edge.target === clickedNode.id)?.source,
            )
          : clickedNode;
      const hasImage =
        sourceNode?.type === "image-input"
          ? typeof sourceNode.data.assetId === "string"
          : sourceNode?.type === "image-generator"
            ? sourceNode.data.outputs?.some(
                (output) =>
                  output.id === sourceNode.data.currentOutputId &&
                  output.mimeType.startsWith("image/"),
              )
            : false;
      if (!sourceNode || !hasImage) return;
      onConnect({
        source: sourceNode.id,
        target: referenceSelectionNodeId,
        sourceHandle: "image",
        targetHandle: "image",
      });
    },
    [referenceSelectionNodeId, nodes, edges, onConnect],
  );
  useEffect(() => {
    if (
      edgeCut &&
      !edges.some((edge) => edge.id === edgeCut.id && edge.selected)
    )
      setEdgeCut(null);
  }, [edgeCut, edges]);
  useEffect(() => {
    if (
      referenceSelectionNodeId &&
      !nodes.some((node) => node.id === referenceSelectionNodeId)
    )
      setReferenceSelectionNodeId(null);
  }, [referenceSelectionNodeId, nodes]);
  const onToolChange = useCallback((tool: CanvasTool) => {
    if (tool === "image") {
      imageInputRef.current?.click();
      setActiveTool("selection");
    } else setActiveTool(tool);
  }, []);
  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setReferenceSelectionNodeId(null);
      setEdgeCut(null);
    };
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, []);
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
      if (!file.type.startsWith("image/")) {
        setImageImportError("请选择图片文件。");
        return;
      }
      if (file.size === 0) {
        setImageImportError("图片文件无效。");
        return;
      }
      if (file.size > MAX_IMAGE_FILE_SIZE) {
        setImageImportError("图片不能超过 10 MB。");
        return;
      }
      setImageImportError(null);
      const nodeId = addNode("image-input");
      if (nodeId) void uploadImage(nodeId, file);
    },
    [addNode, uploadImage],
  );
  const handleCanvasPaste = useCallback(
    (event: React.ClipboardEvent<HTMLElement>) => {
      const target = event.target;
      if (
        !(target instanceof Element) ||
        target.closest(
          'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"], [role="menu"], [role="menuitem"], [role="listbox"], [data-generator-composer]',
        )
      )
        return;

      const itemFiles = Array.from(event.clipboardData.items)
        .filter(
          (item) => item.kind === "file" && item.type.startsWith("image/"),
        )
        .map((item) => item.getAsFile())
        .filter((file): file is File => file !== null);
      const files =
        itemFiles.length > 0
          ? itemFiles
          : Array.from(event.clipboardData.files).filter((file) =>
              file.type.startsWith("image/"),
            );
      if (files.length === 0) return;

      event.preventDefault();
      for (const file of files) importImage(file);
    },
    [importImage],
  );
  const focusCanvasPasteTarget = useCallback(() => {
    setEdgeCut(null);
    canvasPasteTargetRef.current?.focus({ preventScroll: true });
  }, []);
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
    duration: reducedMotion ? 0 : 220,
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
      startImageSelection,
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
      startImageSelection,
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
        <section
          ref={canvasPasteTargetRef}
          aria-label="工作流画布"
          tabIndex={-1}
          onPaste={handleCanvasPaste}
          className="relative min-h-0 min-w-0 flex-1 outline-none"
        >
          <ReactFlow<WorkflowNode, Edge>
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={handleCanvasNodeClick}
            onEdgeClick={(event, edge) => {
              if (referenceSelectionNodeId) return;
              setEdgeCut({
                id: edge.id,
                position: screenToFlowPosition({
                  x: event.clientX,
                  y: event.clientY,
                }),
              });
            }}
            onSelectionStart={() => setEdgeCut(null)}
            onPaneClick={focusCanvasPasteTarget}
            {...viewportMotion}
            isValidConnection={isValidConnection}
            deleteKeyCode={["Backspace", "Delete"]}
            selectionMode={SelectionMode.Partial}
            defaultViewport={canvas.content.viewport}
            panOnDrag={activeTool === "hand" ? true : [1, 2]}
            selectionOnDrag={
              activeTool === "selection" && !referenceSelectionNodeId
            }
            elementsSelectable={!referenceSelectionNodeId}
            nodesDraggable={activeTool !== "hand" && !referenceSelectionNodeId}
            nodesConnectable={
              activeTool !== "hand" && !referenceSelectionNodeId
            }
            fitView={nodes.length === 0}
            minZoom={0.2}
            maxZoom={2}
            className={`workflow-flow${referenceSelectionNodeId ? " workflow-flow--picking-reference" : ""}`}
            style={{
              backgroundColor: backgroundColor ?? "var(--background)",
            }}
          >
            {edgeCut &&
              edges.some((edge) => edge.id === edgeCut.id && edge.selected) && (
                <WorkflowEdgeDeleteButton
                  id={edgeCut.id}
                  position={edgeCut.position}
                  onDelete={() => setEdgeCut(null)}
                />
              )}
          </ReactFlow>
        </section>
        {referenceSelectionNodeId && (
          <output
            style={{ left: `calc(50% - ${rightInset / 2}px)` }}
            className="absolute left-1/2 top-3 z-40 flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-3 rounded-lg border border-border bg-card/95 px-3 py-2 text-sm text-foreground shadow-card backdrop-blur"
          >
            <ImageUp size={16} aria-hidden="true" />
            <span className="whitespace-nowrap">图片/视频选择模式</span>
            <button
              type="button"
              onClick={() => setReferenceSelectionNodeId(null)}
              aria-label="退出"
              title="退出图片/视频选择模式（Esc）"
              className="inline-flex min-h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X size={14} aria-hidden="true" />
              退出
              <kbd className="ml-1 rounded border border-border px-1 py-0.5 text-[10px] font-medium text-muted-foreground">
                Esc
              </kbd>
            </button>
          </output>
        )}
        <WorkflowViewportControls
          rightInset={rightInset}
          backgroundColor={backgroundColor ?? "#FFFFFF"}
          onBackgroundColorChange={setBackgroundColor}
        />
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
          chatOpen={chatOpen && breakpoint === "desktop"}
          sidebarWidth={sidebarWidth}
        />
        <input
          ref={imageInputRef}
          type="file"
          aria-label="上传画布图片"
          accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
          multiple
          className="hidden"
          onChange={(event) => {
            for (const file of Array.from(event.currentTarget.files ?? []))
              importImage(file);
            event.currentTarget.value = "";
          }}
        />
        <CanvasEmptyHint
          empty={nodes.length === 0}
          onOpenChat={() => setChatOpen(true)}
        />
        {(saveError || graph.editError || imageImportError) && (
          <p
            role="alert"
            className="absolute left-3 top-14 z-20 max-w-sm rounded-xl border border-destructive bg-card p-3 text-xs text-destructive"
          >
            {saveError || graph.editError || imageImportError}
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
