"use client";

import { AgentOpenButton } from "@/components/canvas/agent-open-button";
import { useToast } from "@/components/toast";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";

import type { ImageArtifact, VideoArtifact } from "@loomic/shared";
import { CanvasBottomBar } from "../../components/canvas-bottom-bar";
import type { CanvasSelectedElement } from "../../components/canvas-editor";
import { CanvasEditor } from "../../components/canvas-editor";
import { CanvasEmptyHint } from "../../components/canvas-empty-hint";
import { CanvasFilesPanel } from "../../components/canvas-files-panel";
import { CanvasLayersPanel } from "../../components/canvas-layers-panel";
import { CanvasLogoMenu } from "../../components/canvas-logo-menu";
import { ChatSidebar } from "../../components/chat-sidebar";
import { EditableProjectName } from "../../components/editable-project-name";
import { LoadingScreen } from "../../components/loading-screen";
import { useWebSocket } from "../../hooks/use-websocket";
import { useAuth } from "../../lib/auth-context";
import {
  fetchAsDataURL,
  insertImageOnCanvas,
  insertVideoOnCanvas,
} from "../../lib/canvas-elements";
import {
  canvasSceneElements,
  mergeCanvasElements,
} from "../../lib/canvas-sync";
import {
  type CanvasImageItem,
  getCanvasImageItems,
} from "../../lib/canvas-transform";
import { clientLogger } from "../../lib/client-logger";
import type {
  ExcalidrawApi,
  ExcalidrawElement,
  ExcalidrawFile,
} from "../../lib/excalidraw-types";
import { fetchCanvas, fetchProject } from "../../lib/server-api";

function CanvasPageContent() {
  const { error: toastError } = useToast();
  const searchParams = useSearchParams();
  const canvasId = searchParams.get("id");
  const initialSessionId = searchParams.get("session") ?? undefined;
  // Capture prompt once — router.replace will strip it from URL, but the
  // value must survive for the auto-send effect in ChatSidebar.
  const [initialPrompt] = useState(
    () => searchParams.get("prompt") ?? undefined,
  );
  const { session, loading: authLoading } = useAuth();
  const router = useRouter();

  const [canvasData, setCanvasData] = useState<{
    id: string;
    name: string;
    projectId: string;
    version: number;
    content: {
      elements: Record<string, unknown>[];
      appState: Record<string, unknown>;
      files: Record<string, Record<string, unknown>>;
      connections?: unknown[] | undefined;
    };
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pageLoading, setPageLoading] = useState(true);
  // Default chat open on desktop, closed on mobile/tablet to avoid blocking canvas
  const [chatOpen, setChatOpen] = useState(() => {
    if (typeof window === "undefined") return true;
    return window.innerWidth >= 1024;
  });
  const [sidebarWidth, setSidebarWidth] = useState(400);
  const [layersOpen, setLayersOpen] = useState(false);

  // Debug: log sidebar width changes
  const handleSidebarWidthChange = useCallback((width: number) => {
    clientLogger.debug("canvas_sidebar_width_received", { width });
    setSidebarWidth(width);
  }, []);

  const [filesOpen, setFilesOpen] = useState(false);
  const [projectName, setProjectName] = useState("Untitled");
  const [selectedCanvasElements, setSelectedCanvasElements] = useState<
    CanvasSelectedElement[]
  >([]);

  const savedSceneRef = useRef<{
    canvasId: string;
    version: number;
    elements: readonly ExcalidrawElement[];
  } | null>(null);
  const handleCanvasSaved = useCallback(
    (elements: readonly ExcalidrawElement[], version: number) => {
      const previous = savedSceneRef.current;
      if (previous && version >= previous.version)
        savedSceneRef.current = { ...previous, elements, version };
    },
    [],
  );
  const excalidrawApiRef = useRef<ExcalidrawApi | null>(null);
  const [excalidrawApi, setExcalidrawApi] = useState<ExcalidrawApi | null>(
    null,
  );

  const routerRef = useRef(router);
  routerRef.current = router;

  // Stable callbacks for panel toggles to prevent re-renders of child components
  const handleOpenChat = useCallback(() => setChatOpen(true), []);
  const handleToggleChat = useCallback(() => setChatOpen((v) => !v), []);
  const handleToggleLayers = useCallback(() => {
    setLayersOpen((v) => !v);
    setFilesOpen(false);
  }, []);
  const handleToggleFiles = useCallback(() => {
    setFilesOpen((v) => !v);
    setLayersOpen(false);
  }, []);
  const handleCloseLayers = useCallback(() => setLayersOpen(false), []);
  const handleCloseFiles = useCallback(() => setFilesOpen(false), []);

  const accessToken = session?.access_token;
  const accessTokenRef = useRef(accessToken);
  accessTokenRef.current = accessToken;

  const getToken = useCallback(() => accessTokenRef.current ?? null, []);
  const ws = useWebSocket(getToken);

  const handleApiReady = useCallback((api: ExcalidrawApi) => {
    excalidrawApiRef.current = api;
    setExcalidrawApi(api);
  }, []);

  const handleCanvasSync = useCallback(
    async (required = false) => {
      const api = excalidrawApiRef.current;
      const token = accessTokenRef.current;
      if (!api || !token || !canvasData) {
        if (required)
          throw new Error("Canvas is not ready for synchronization");
        return;
      }
      try {
        const { canvas } = await fetchCanvas(token, canvasData.id);
        const elements = canvasSceneElements(canvas.content);
        const files = (canvas.content as Record<string, unknown>).files as
          | Record<
              string,
              {
                id?: string;
                dataURL?: string;
                storageUrl?: string;
                mimeType?: string;
                created?: number;
              }
            >
          | undefined;

        // A private Storage file is returned as a short-lived storageUrl. Resolve
        // it through the server proxy before handing it to Excalidraw; addFiles
        // requires a dataURL and silently ignores entries without one.
        if (files && Object.keys(files).length > 0) {
          const resolvedFiles = await Promise.all(
            Object.entries(files).map(async ([fileId, file]) => {
              const loaded = api.getFiles()[fileId];
              if (loaded) return loaded;
              if (
                typeof file.dataURL === "string" &&
                file.dataURL.length > 0 &&
                !file.dataURL.startsWith("oss://")
              ) {
                return {
                  id: file.id ?? fileId,
                  dataURL: file.dataURL,
                  mimeType: file.mimeType ?? "application/octet-stream",
                  created: file.created ?? Date.now(),
                };
              }

              if (typeof file.storageUrl !== "string" || !file.storageUrl) {
                return null;
              }

              try {
                return {
                  id: file.id ?? fileId,
                  dataURL: await fetchAsDataURL(file.storageUrl),
                  mimeType: file.mimeType ?? "application/octet-stream",
                  created: file.created ?? Date.now(),
                };
              } catch (error) {
                console.warn(
                  `[canvas] failed to resolve synced file ${fileId}:`,
                  error,
                );
                throw error;
              }
            }),
          );

          const usableFiles = resolvedFiles.filter(
            (
              file,
            ): file is {
              id: string;
              dataURL: string;
              mimeType: string;
              created: number;
            } => file !== null,
          );

          if (usableFiles.length > 0) api.addFiles(usableFiles);
        }

        const saved = savedSceneRef.current;
        if (
          !saved ||
          saved.canvasId !== canvas.id ||
          saved.version > canvas.version
        )
          throw new Error("Canvas changed during synchronization");
        const merged = mergeCanvasElements(
          saved.elements,
          api.getSceneElements(),
          elements,
        );
        savedSceneRef.current = {
          canvasId: canvas.id,
          version: canvas.version,
          elements,
        };
        setCanvasData((current) =>
          current
            ? {
                ...current,
                version: canvas.version,
                content: { ...current.content, ...canvas.content },
              }
            : current,
        );
        api.updateScene({ elements: merged, captureUpdate: "IMMEDIATELY" });
      } catch (err) {
        console.warn("Failed to sync canvas:", err);
        if (required) throw err;
      }
    },
    [canvasData],
  );

  const handleVideoGenerated = useCallback(
    async (artifact: VideoArtifact) => {
      try {
        if (artifact.canvasInsertError) {
          toastError(artifact.canvasInsertError);
          return;
        }
        if (artifact.canvasElementId) {
          await handleCanvasSync(true);
          return;
        }
        const api = excalidrawApiRef.current;
        if (api) await insertVideoOnCanvas(api, artifact);
      } catch (error) {
        console.warn("Failed to insert video on canvas:", error);
      }
    },
    [handleCanvasSync, toastError],
  );

  const insertImageArtifact = useCallback(
    async (artifact: ImageArtifact) => {
      if (artifact.canvasInsertError) {
        toastError(artifact.canvasInsertError);
        return;
      }
      if (artifact.canvasElementId) {
        await handleCanvasSync(true);
        return;
      }
      const api = excalidrawApiRef.current;
      if (!api) throw new Error("Canvas is not ready for image insertion");
      await insertImageOnCanvas(
        api,
        artifact,
        accessTokenRef.current ?? undefined,
      );
    },
    [handleCanvasSync, toastError],
  );

  const handleSessionChange = useCallback(
    (sessionId: string) => {
      if (!canvasId) return;
      // Update URL: set session param, remove prompt param to prevent re-send on refresh
      routerRef.current.replace(`/canvas?id=${canvasId}&session=${sessionId}`);
    },
    [canvasId],
  );

  const handleRequestCanvasImages = useCallback((): CanvasImageItem[] => {
    const api = excalidrawApiRef.current;
    if (!api) return [];
    const elements: readonly ExcalidrawElement[] = api.getSceneElements() ?? [];
    const files: Record<string, ExcalidrawFile> = api.getFiles() ?? {};
    return getCanvasImageItems(
      elements,
      files,
      canvasData?.content.files ?? {},
    );
  }, [canvasData]);

  // Reload when switching canvases.
  useEffect(() => {
    if (authLoading) return;
    const token = accessToken;
    if (!canvasId || !token) return;

    setPageLoading(true);
    fetchCanvas(token, canvasId)
      .then((data) => {
        const c = data.canvas;
        savedSceneRef.current = {
          canvasId: c.id,
          version: c.version,
          elements: canvasSceneElements(c.content),
        };
        setCanvasData({
          id: c.id,
          name: c.name,
          projectId: c.projectId,
          version: c.version,
          content: {
            elements: c.content.elements ?? [],
            appState: c.content.appState ?? {},
            files: c.content.files ?? {},
            connections: c.content.connections,
          },
        });
        setPageLoading(false);
        fetchProject(token, c.projectId)
          .then((projectData) => {
            setProjectName(projectData.project.name ?? "Untitled");
          })
          .catch((err) => console.warn("Failed to fetch project:", err));
      })
      .catch((err) => {
        console.error("[canvas] failed to load canvas:", err);
        setError("Failed to load canvas.");
        setPageLoading(false);
      });
  }, [authLoading, accessToken, canvasId]);

  if (!canvasId) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-sm text-muted-foreground">No canvas ID specified.</p>
      </div>
    );
  }

  if (authLoading || pageLoading) {
    return <LoadingScreen />;
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-sm text-destructive">{error}</p>
      </div>
    );
  }

  if (!canvasData || !accessToken) return null;

  return (
    <div className="flex h-screen w-screen overflow-hidden">
      {/* Top-left navigation bar */}
      <div className="absolute top-3 left-3 z-20 flex items-center gap-1.5">
        <CanvasLogoMenu
          accessToken={accessToken}
          projectId={canvasData.projectId}
          canvasId={canvasData.id}
          excalidrawApi={excalidrawApi}
        />
        <EditableProjectName
          accessToken={accessToken}
          projectId={canvasData.projectId}
          initialName={projectName}
        />
      </div>
      {/* Canvas always takes full width; on mobile/tablet, ChatSidebar overlays instead of side-by-side */}
      <div className="flex-1 relative min-w-0 overflow-hidden">
        {/* Header buttons group — canvas area top-right */}
        <AgentOpenButton open={chatOpen} onOpen={handleOpenChat} />
        <CanvasEditor
          key={canvasData.id}
          canvasId={canvasData.id}
          projectId={canvasData.projectId}
          accessToken={accessToken}
          initialContent={canvasData.content}
          initialVersion={canvasData.version}
          onApiReady={handleApiReady}
          onSaved={handleCanvasSaved}
          leftPanelOpen={layersOpen || filesOpen}
          chatOpen={chatOpen}
          sidebarWidth={sidebarWidth}
          onSelectionChange={setSelectedCanvasElements}
        />
        <CanvasEmptyHint
          excalidrawApi={excalidrawApi}
          onOpenChat={handleOpenChat}
        />
        <CanvasBottomBar
          excalidrawApi={excalidrawApi}
          layersOpen={layersOpen}
          onToggleLayers={handleToggleLayers}
          filesOpen={filesOpen}
          onToggleFiles={handleToggleFiles}
          leftPanelOpen={layersOpen || filesOpen}
        />
        <CanvasLayersPanel
          excalidrawApi={excalidrawApi}
          open={layersOpen}
          onClose={handleCloseLayers}
        />
        <CanvasFilesPanel
          excalidrawApi={excalidrawApi}
          open={filesOpen}
          onClose={handleCloseFiles}
        />
      </div>
      <ChatSidebar
        key={canvasData.id}
        accessToken={accessToken}
        canvasId={canvasData.id}
        open={chatOpen}
        onToggle={handleToggleChat}
        onImageGenerated={insertImageArtifact}
        onVideoGenerated={handleVideoGenerated}
        onCanvasSync={handleCanvasSync}
        initialPrompt={initialPrompt}
        initialSessionId={initialSessionId}
        onSessionChange={handleSessionChange}
        onRequestCanvasImages={handleRequestCanvasImages}
        ws={ws}
        selectedCanvasElements={selectedCanvasElements}
        onWidthChange={handleSidebarWidthChange}
      />
    </div>
  );
}

export default function CanvasPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <CanvasPageContent />
    </Suspense>
  );
}
