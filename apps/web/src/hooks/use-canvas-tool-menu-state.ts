import { useCallback, useEffect, useRef, useState } from "react";

import { isVideoUrl } from "../lib/canvas-elements";
import {
  type ImageGeneratorData,
  createImageGeneratorElement,
  getImageGeneratorData,
  isImageGeneratorElement,
} from "../lib/canvas-image-generator";
import {
  type VideoGeneratorData,
  createVideoGeneratorElement,
  getVideoGeneratorData,
  isVideoGeneratorElement,
} from "../lib/canvas-video-generator";
import type { ExcalidrawApi, ExcalidrawElement } from "../lib/excalidraw-types";

type Bounds = { x: number; y: number; width: number; height: number };
type VideoPlayerData = {
  videoUrl: string;
  mimeType: string;
  durationSeconds?: number;
  title?: string;
};

export function useCanvasToolMenuState(excalidrawApi: ExcalidrawApi) {
  const [activeTool, setActiveTool] = useState<string>("selection");
  const [activeGeneratorId, setActiveGeneratorId] = useState<string | null>(
    null,
  );
  const [generatorData, setGeneratorData] = useState<ImageGeneratorData | null>(
    null,
  );
  const [generatorBounds, setGeneratorBounds] = useState<Bounds | null>(null);
  const [activeVideoGenId, setActiveVideoGenId] = useState<string | null>(null);
  const [videoGenData, setVideoGenData] = useState<VideoGeneratorData | null>(
    null,
  );
  const [videoGenBounds, setVideoGenBounds] = useState<Bounds | null>(null);
  const [activeVideoPlayerId, setActiveVideoPlayerId] = useState<string | null>(
    null,
  );
  const [videoPlayerData, setVideoPlayerData] =
    useState<VideoPlayerData | null>(null);
  const [videoPlayerBounds, setVideoPlayerBounds] = useState<Bounds | null>(
    null,
  );
  const [canvasScrollZoom, setCanvasScrollZoom] = useState({
    scrollX: 0,
    scrollY: 0,
    zoom: 1,
  });
  const [generatingElements, setGeneratingElements] = useState<
    Array<{
      id: string;
      screenX: number;
      screenY: number;
      screenW: number;
      screenH: number;
      model?: string;
    }>
  >([]);
  const activeGeneratorIdRef = useRef(activeGeneratorId);
  const activeVideoGenIdRef = useRef(activeVideoGenId);
  const activeVideoPlayerIdRef = useRef(activeVideoPlayerId);
  const previousGeneratingKeyRef = useRef("");
  activeGeneratorIdRef.current = activeGeneratorId;
  activeVideoGenIdRef.current = activeVideoGenId;
  activeVideoPlayerIdRef.current = activeVideoPlayerId;

  const closeAllPanels = useCallback(() => {
    setActiveGeneratorId(null);
    setGeneratorData(null);
    setGeneratorBounds(null);
    setActiveVideoGenId(null);
    setVideoGenData(null);
    setVideoGenBounds(null);
    setActiveVideoPlayerId(null);
    setVideoPlayerData(null);
    setVideoPlayerBounds(null);
  }, []);

  useEffect(() => {
    const unsubscribe = excalidrawApi.onChange(
      (elements: readonly ExcalidrawElement[], appState) => {
        const tool = appState?.activeTool?.type;
        if (tool)
          setActiveTool((current) => (current === tool ? current : tool));
        const scrollX = appState?.scrollX ?? 0;
        const scrollY = appState?.scrollY ?? 0;
        const zoom = appState?.zoom?.value ?? 1;
        setCanvasScrollZoom((current) =>
          current.scrollX === scrollX &&
          current.scrollY === scrollY &&
          current.zoom === zoom
            ? current
            : { scrollX, scrollY, zoom },
        );

        const selectedIds = appState?.selectedElementIds ?? {};
        const selectedElements = elements.filter(
          (element) => selectedIds[element.id] && !element.isDeleted,
        );
        const currentGeneratorId = activeGeneratorIdRef.current;
        const currentVideoId = activeVideoGenIdRef.current;
        const closeOtherPanels = () => {
          if (currentGeneratorId) {
            setActiveGeneratorId(null);
            setGeneratorData(null);
            setGeneratorBounds(null);
          }
          if (currentVideoId) {
            setActiveVideoGenId(null);
            setVideoGenData(null);
            setVideoGenBounds(null);
          }
          if (activeVideoPlayerIdRef.current) {
            setActiveVideoPlayerId(null);
            setVideoPlayerData(null);
            setVideoPlayerBounds(null);
          }
        };

        if (selectedElements.length === 1) {
          const selected = selectedElements[0];
          if (!selected) return;
          const bounds = {
            x: selected.x,
            y: selected.y,
            width: selected.width,
            height: selected.height,
          };
          if (isImageGeneratorElement(selected)) {
            if (currentGeneratorId !== selected.id) {
              setActiveGeneratorId(selected.id);
              setGeneratorData(getImageGeneratorData(selected));
              closeOtherPanels();
            }
            setGeneratorBounds(bounds);
          } else if (isVideoGeneratorElement(selected)) {
            if (currentVideoId !== selected.id) {
              setActiveVideoGenId(selected.id);
              setVideoGenData(getVideoGeneratorData(selected));
              closeOtherPanels();
            }
            setVideoGenBounds(bounds);
          } else if (
            selected.type === "embeddable" &&
            (isVideoUrl(
              typeof selected.link === "string" ? selected.link : "",
            ) ||
              selected.customData?.isVideo === true)
          ) {
            if (activeVideoPlayerIdRef.current !== selected.id) {
              const videoUrl =
                typeof selected.link === "string" ? selected.link : "";
              setActiveVideoPlayerId(selected.id);
              setVideoPlayerData({
                videoUrl,
                mimeType:
                  typeof selected.customData?.mimeType === "string"
                    ? selected.customData.mimeType
                    : "video/mp4",
                ...(typeof selected.customData?.durationSeconds === "number"
                  ? { durationSeconds: selected.customData.durationSeconds }
                  : {}),
                ...(typeof selected.customData?.title === "string"
                  ? { title: selected.customData.title }
                  : {}),
              });
              closeOtherPanels();
            }
            setVideoPlayerBounds(bounds);
          } else if (
            currentGeneratorId ||
            currentVideoId ||
            activeVideoPlayerIdRef.current
          ) {
            closeAllPanels();
          }
        } else if (
          currentGeneratorId ||
          currentVideoId ||
          activeVideoPlayerIdRef.current
        ) {
          closeAllPanels();
        }

        const generating = elements.filter(
          (element) =>
            !element.isDeleted &&
            (isImageGeneratorElement(element) ||
              isVideoGeneratorElement(element)) &&
            element.customData?.status === "generating",
        );
        const key = generating
          .map(
            (element) =>
              `${element.id}:${element.x}:${element.y}:${element.width}:${element.height}`,
          )
          .join("|");
        if (key === previousGeneratingKeyRef.current) return;
        previousGeneratingKeyRef.current = key;
        setGeneratingElements(
          generating.map((element) => ({
            id: element.id,
            screenX: (element.x + scrollX) * zoom,
            screenY: (element.y + scrollY) * zoom,
            screenW: element.width * zoom,
            screenH: element.height * zoom,
            ...(typeof element.customData?.model === "string"
              ? { model: element.customData.model }
              : {}),
          })),
        );
      },
    );
    return unsubscribe;
  }, [excalidrawApi, closeAllPanels]);

  const handleToolChange = useCallback(
    (tool: string) => {
      excalidrawApi.setActiveTool({ type: tool });
    },
    [excalidrawApi],
  );
  const handleCreateImageGenerator = useCallback(() => {
    const id = createImageGeneratorElement(excalidrawApi);
    excalidrawApi.updateScene({
      appState: { selectedElementIds: { [id]: true } },
    });
    setActiveGeneratorId(id);
    const element = excalidrawApi
      .getSceneElements()
      .find((item) => item.id === id);
    if (element) {
      setGeneratorData(getImageGeneratorData(element));
      setGeneratorBounds({
        x: element.x,
        y: element.y,
        width: element.width,
        height: element.height,
      });
    }
  }, [excalidrawApi]);
  const handleCreateVideoGenerator = useCallback(() => {
    const id = createVideoGeneratorElement(excalidrawApi, {
      aspectRatio: "16:9",
    });
    excalidrawApi.updateScene({
      appState: { selectedElementIds: { [id]: true } },
    });
    setActiveVideoGenId(id);
    const element = excalidrawApi
      .getSceneElements()
      .find((item) => item.id === id);
    if (element) {
      setVideoGenData(getVideoGeneratorData(element));
      setVideoGenBounds({
        x: element.x,
        y: element.y,
        width: element.width,
        height: element.height,
      });
    }
  }, [excalidrawApi]);
  const closeImageGenerator = useCallback(() => {
    setActiveGeneratorId(null);
    setGeneratorData(null);
    setGeneratorBounds(null);
  }, []);
  const closeVideoGenerator = useCallback(() => {
    setActiveVideoGenId(null);
    setVideoGenData(null);
    setVideoGenBounds(null);
  }, []);
  const closeVideoPlayer = useCallback(() => {
    setActiveVideoPlayerId(null);
    setVideoPlayerData(null);
    setVideoPlayerBounds(null);
  }, []);

  return {
    activeTool,
    activeGeneratorId,
    generatorData,
    generatorBounds,
    activeVideoGenId,
    videoGenData,
    videoGenBounds,
    activeVideoPlayerId,
    videoPlayerData,
    videoPlayerBounds,
    canvasScrollZoom,
    generatingElements,
    handleToolChange,
    handleCreateImageGenerator,
    handleCreateVideoGenerator,
    closeImageGenerator,
    closeVideoGenerator,
    closeVideoPlayer,
  };
}
