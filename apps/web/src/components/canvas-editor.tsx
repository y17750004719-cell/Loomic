"use client";

import "@excalidraw/excalidraw/index.css";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  type ElementConnection,
  elementConnectionSchema,
  getCanvasConnections,
  getElementConnectionError,
  stripElementConnections,
} from "@loomic/shared";
import { useTheme } from "next-themes";
import dynamic from "next/dynamic";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useCanvasPersistence } from "../hooks/use-canvas-persistence";
import { getConnectedImageInputs, isVideoUrl } from "../lib/canvas-elements";
import { isImageGeneratorElement } from "../lib/canvas-image-generator";
import {
  parseCanvasElements,
  toExcalidrawInitialData,
} from "../lib/excalidraw-types";
import type {
  ExcalidrawApi,
  ExcalidrawAppState,
  ExcalidrawElement,
} from "../lib/excalidraw-types";
import { CanvasConnectionOverlay } from "./canvas-connection-overlay";
import { CanvasToolMenu } from "./canvas-tool-menu";
import { CanvasRefImagePicker } from "./canvas/canvas-ref-image-picker";
import { VideoCanvasElement } from "./canvas/video-canvas-element";
import { ErrorBoundary } from "./error-boundary";

const Excalidraw = dynamic(
  () => import("@excalidraw/excalidraw").then((mod) => mod.Excalidraw),
  { ssr: false },
);

export type { CanvasSelectedElement } from "../hooks/use-canvas-persistence";
import type { CanvasSelectedElement } from "../hooks/use-canvas-persistence";

type CanvasEditorProps = {
  canvasId: string;
  projectId: string;
  accessToken: string;
  initialVersion?: number | undefined;
  initialContent: {
    elements: Record<string, unknown>[];
    appState: Record<string, unknown>;
    files: Record<string, Record<string, unknown>>;
    connections?: unknown[] | undefined;
  };
  onApiReady?: (api: ExcalidrawApi) => void;
  onSaved?: (elements: readonly ExcalidrawElement[], version: number) => void;
  leftPanelOpen?: boolean;
  chatOpen?: boolean;
  sidebarWidth?: number;
  onSelectionChange?: (elements: CanvasSelectedElement[]) => void;
};

export function CanvasEditor({
  canvasId,
  projectId,
  accessToken,
  initialVersion,
  initialContent,
  onApiReady,
  onSaved,
  leftPanelOpen,
  chatOpen,
  sidebarWidth,
  onSelectionChange,
}: CanvasEditorProps) {
  const { resolvedTheme } = useTheme();
  const editorRef = useRef<HTMLDivElement>(null);
  const [imagePickerTargetId, setImagePickerTargetId] = useState<string | null>(
    null,
  );
  const cancelImagePicker = useCallback(() => setImagePickerTargetId(null), []);
  const initialConnections = useMemo(() => {
    if (Array.isArray(initialContent.connections)) {
      return initialContent.connections.flatMap((value) => {
        const parsed = elementConnectionSchema.safeParse(value);
        return parsed.success ? [parsed.data] : [];
      });
    }
    return getCanvasConnections(initialContent.elements);
  }, [initialContent.connections, initialContent.elements]);
  const [connections, setConnections] =
    useState<ElementConnection[]>(initialConnections);
  const connectionsRef = useRef(connections);
  connectionsRef.current = connections;
  const initialElements = useMemo(
    () =>
      stripElementConnections(initialContent.elements).map((element) => {
        const outgoing = initialConnections.filter(
          (connection) => connection.fromElementId === element.id,
        );
        return outgoing.length === 0
          ? element
          : {
              ...element,
              customData: {
                ...(element.customData as Record<string, unknown> | undefined),
                connections: outgoing,
              },
            };
      }),
    [initialContent.elements, initialConnections],
  );
  const [scene, setScene] = useState(() => ({
    elements: parseCanvasElements(initialElements),
    appState: {
      zoom: { value: 1 },
      scrollX: 0,
      scrollY: 0,
      selectedElementIds: {} as Record<string, boolean>,
      selectionElement: null as Exclude<
        ExcalidrawAppState["selectionElement"],
        undefined
      >,
    },
  }));
  const sceneKeyRef = useRef("");
  useEffect(() => {
    if (
      imagePickerTargetId &&
      !scene.elements.some(
        (element) =>
          element.id === imagePickerTargetId &&
          !element.isDeleted &&
          !element.locked &&
          isImageGeneratorElement(element),
      )
    )
      cancelImagePicker();
  }, [imagePickerTargetId, scene.elements, cancelImagePicker]);
  const {
    excalidrawApi,
    inlineFiles,
    handleExcalidrawApi,
    handleChange,
    saveError,
  } = useCanvasPersistence({
    canvasId,
    projectId,
    accessToken,
    initialVersion,
    initialContent,
    connections,
    ...(onApiReady ? { onApiReady } : {}),
    ...(onSaved ? { onSaved } : {}),
    ...(onSelectionChange ? { onSelectionChange } : {}),
  });
  const handleSceneChange = useCallback(
    (elements: readonly ExcalidrawElement[], appState: ExcalidrawAppState) => {
      handleChange(elements, appState);
      const mirroredConnections = getCanvasConnections(elements);
      if (
        JSON.stringify(mirroredConnections) !==
        JSON.stringify(connectionsRef.current)
      ) {
        setConnections(mirroredConnections);
      }
      const view = {
        zoom: { value: appState.zoom.value },
        scrollX: appState.scrollX,
        scrollY: appState.scrollY,
        selectedElementIds: { ...appState.selectedElementIds },
        selectionElement: appState.selectionElement
          ? { ...appState.selectionElement }
          : null,
      };
      const key = JSON.stringify([
        elements.map((element) => [
          element.id,
          element.type,
          element.x,
          element.y,
          element.width,
          element.height,
          element.angle,
          element.isDeleted,
          element.locked,
          element.link,
          element.customData,
        ]),
        view,
      ]);
      if (key === sceneKeyRef.current) return;
      sceneKeyRef.current = key;
      setScene({ elements: [...elements], appState: view });
    },
    [handleChange],
  );
  const handleApiReady = useCallback(
    (api: ExcalidrawImperativeAPI) => {
      const canvasApi = api as unknown as ExcalidrawApi;
      handleExcalidrawApi(canvasApi);
      handleSceneChange(canvasApi.getSceneElements(), canvasApi.getAppState());
    },
    [handleExcalidrawApi, handleSceneChange],
  );
  const updateConnections = useCallback(
    (next: ElementConnection[]) => {
      if (!excalidrawApi) return;
      setConnections(next);
      const elements = excalidrawApi.getSceneElements().map((element) => {
        const outgoing = next.filter(
          (connection) => connection.fromElementId === element.id,
        );
        if (
          JSON.stringify(element.customData?.connections ?? []) ===
          JSON.stringify(outgoing)
        )
          return element;
        const sanitized = (stripElementConnections([element])[0] ??
          element) as ExcalidrawElement;
        return {
          ...sanitized,
          ...(outgoing.length > 0
            ? {
                customData: {
                  ...(sanitized.customData as
                    | Record<string, unknown>
                    | undefined),
                  connections: outgoing,
                },
              }
            : {}),
          version:
            (typeof element.version === "number" ? element.version : 0) + 1,
          versionNonce: Math.floor(Math.random() * 2_000_000_000),
          updated: Date.now(),
        } as ExcalidrawElement;
      });
      excalidrawApi.updateScene({ elements, captureUpdate: "IMMEDIATELY" });
      handleSceneChange(elements, excalidrawApi.getAppState());
    },
    [excalidrawApi, handleSceneChange],
  );
  const createConnection = useCallback(
    (connection: ElementConnection) => {
      if (!excalidrawApi) return;
      const elements = excalidrawApi.getSceneElements();
      if (!getElementConnectionError(connection, elements, connections))
        updateConnections([...connections, connection]);
    },
    [connections, excalidrawApi, updateConnections],
  );
  const selectReferenceImage = useCallback(
    (elementId: string) => {
      if (!excalidrawApi || !imagePickerTargetId) return "参考图选择已取消";
      const elements = excalidrawApi.getSceneElements();
      const source = elements.find((element) => element.id === elementId);
      const target = elements.find(
        (element) => element.id === imagePickerTargetId,
      );
      if (
        source?.type !== "image" ||
        isImageGeneratorElement(source) ||
        source.locked ||
        !target ||
        target.locked ||
        !isImageGeneratorElement(target)
      )
        return "请选择可用的图片";
      const connection: ElementConnection = {
        id: crypto.randomUUID(),
        fromElementId: elementId,
        toElementId: imagePickerTargetId,
        dataType: "image",
      };
      const error = getElementConnectionError(
        connection,
        elements,
        connections,
      );
      if (error) return error;
      try {
        getConnectedImageInputs(excalidrawApi, imagePickerTargetId, [
          connection,
        ]);
      } catch {
        return "图片尚未加载完成，请稍后重试";
      }
      createConnection(connection);
      excalidrawApi.updateScene({
        appState: { selectedElementIds: { [imagePickerTargetId]: true } },
        captureUpdate: "NEVER",
      });
      cancelImagePicker();
      return null;
    },
    [
      excalidrawApi,
      imagePickerTargetId,
      connections,
      createConnection,
      cancelImagePicker,
    ],
  );
  const deleteConnections = useCallback(
    (ids: readonly string[]) => {
      updateConnections(
        connections.filter((connection) => !ids.includes(connection.id)),
      );
      editorRef.current?.querySelector<HTMLElement>(".excalidraw")?.focus();
    },
    [connections, updateConnections],
  );
  const initialData = useMemo(
    () =>
      toExcalidrawInitialData({
        elements: initialElements,
        appState: initialContent.appState,
        files: inlineFiles,
      }),
    [initialElements, initialContent.appState, inlineFiles],
  );
  const renderEmbeddable = useCallback(
    (element: ExcalidrawElement, _appState: unknown) => {
      const link = element.link;
      if (typeof link !== "string" || !isVideoUrl(link)) return null;
      return (
        <VideoCanvasElement
          src={link}
          width={element.width ?? 640}
          height={element.height ?? 360}
        />
      );
    },
    [],
  );
  const validateEmbeddable = useCallback(() => true, []);

  return (
    <ErrorBoundary
      onError={(error) =>
        console.error("[canvas-editor] render crashed:", error)
      }
    >
      <div ref={editorRef} className="relative h-full w-full">
        <Excalidraw
          handleKeyboardGlobally={false}
          theme={resolvedTheme === "dark" ? "dark" : "light"}
          initialData={initialData}
          onChange={handleSceneChange}
          excalidrawAPI={handleApiReady}
          renderEmbeddable={renderEmbeddable}
          validateEmbeddable={validateEmbeddable}
        />
        {excalidrawApi && (
          <CanvasConnectionOverlay
            elements={scene.elements}
            connections={connections}
            appState={scene.appState}
            onConnectionCreate={createConnection}
            onConnectionsDelete={deleteConnections}
            onConnectionSelect={(additive) => {
              if (!additive)
                excalidrawApi.updateScene({
                  appState: { selectedElementIds: {} },
                  captureUpdate: "NEVER",
                });
            }}
          />
        )}
        {saveError && (
          <p
            role="alert"
            className="absolute bottom-32 left-1/2 z-30 max-w-md -translate-x-1/2 rounded-lg bg-destructive px-4 py-2 text-sm text-destructive-foreground"
          >
            {saveError}
          </p>
        )}
        {imagePickerTargetId && excalidrawApi && (
          <CanvasRefImagePicker
            canvasRef={editorRef}
            excalidrawApi={excalidrawApi}
            key={imagePickerTargetId}
            elements={scene.elements}
            connections={connections}
            appState={scene.appState}
            targetId={imagePickerTargetId}
            onSelect={selectReferenceImage}
            onCancel={cancelImagePicker}
          />
        )}
        {excalidrawApi && (
          <MemoizedCanvasToolMenu
            accessToken={accessToken}
            projectId={projectId}
            canvasId={canvasId}
            excalidrawApi={excalidrawApi}
            leftPanelOpen={leftPanelOpen ?? false}
            chatOpen={chatOpen ?? false}
            sidebarWidth={sidebarWidth ?? 400}
            connections={connections}
            imagePickerTargetId={imagePickerTargetId}
            onSelectFromCanvas={setImagePickerTargetId}
            onDeleteConnection={(connectionId) =>
              deleteConnections([connectionId])
            }
          />
        )}
      </div>
    </ErrorBoundary>
  );
}

const MemoizedCanvasToolMenu = memo(CanvasToolMenu);
