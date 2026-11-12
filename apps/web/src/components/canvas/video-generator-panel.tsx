"use client";

import type { ElementConnection } from "@loomic/shared";
import { useState } from "react";
import { createPortal } from "react-dom";

import { useVideoGeneratorPanel } from "../../hooks/use-video-generator-panel";
import type { VideoGeneratorData } from "../../lib/canvas-video-generator";
import type { ExcalidrawApi } from "../../lib/excalidraw-types";
import { GeneratorComposer } from "./generator-composer";
import { VideoGeneratorControls } from "./video-generator-controls";
import {
  type VideoFrame,
  VideoGeneratorFrames,
} from "./video-generator-frames";

type VideoGeneratorPanelProps = {
  elementId: string;
  elementBounds: { x: number; y: number; width: number; height: number };
  data: VideoGeneratorData;
  excalidrawApi: ExcalidrawApi;
  accessToken: string;
  canvasScrollZoom: { scrollX: number; scrollY: number; zoom: number };
  connections?: readonly ElementConnection[];
  onClose: () => void;
};

export function VideoGeneratorPanel({
  elementId,
  elementBounds,
  data,
  excalidrawApi,
  accessToken,
  canvasScrollZoom,
  connections,
  onClose,
}: VideoGeneratorPanelProps) {
  const [firstFrame, setFirstFrame] = useState<VideoFrame | null>(null);
  const [lastFrame, setLastFrame] = useState<VideoFrame | null>(null);

  const {
    prompt,
    setPrompt,
    model,
    aspectRatio,
    duration,
    resolution,
    loading,
    error,
    models,
    currentModel,
    durationOptions,
    resolutionOptions,
    currentPriceRate,
    showModelDropdown,
    setShowModelDropdown,
    showParamsPopover,
    setShowParamsPopover,
    panelRef,
    textareaRef,
    screenX,
    screenY,
    handleAspectRatioChange,
    handleDurationChange,
    handleResolutionChange,
    handleModelChange,
    handleGenerate,
  } = useVideoGeneratorPanel({
    elementId,
    elementBounds,
    data,
    excalidrawApi,
    accessToken,
    canvasScrollZoom,
    connections,
    onClose,
  });

  return createPortal(
    <GeneratorComposer
      kind="video"
      panelRef={panelRef}
      textareaRef={textareaRef}
      position={{ x: screenX, y: screenY }}
      prompt={prompt}
      onPromptChange={setPrompt}
      onGenerate={() => void handleGenerate(firstFrame, lastFrame)}
      loading={loading}
      references={
        <VideoGeneratorFrames
          firstFrame={firstFrame}
          lastFrame={lastFrame}
          onFirstFrame={setFirstFrame}
          onLastFrame={setLastFrame}
        />
      }
    >
      <VideoGeneratorControls
        model={model}
        aspectRatio={aspectRatio}
        duration={duration}
        resolution={resolution}
        loading={loading}
        error={error}
        models={models}
        currentModel={currentModel}
        durationOptions={durationOptions}
        resolutionOptions={resolutionOptions}
        currentPriceRate={currentPriceRate}
        showModelDropdown={showModelDropdown}
        setShowModelDropdown={setShowModelDropdown}
        showParamsPopover={showParamsPopover}
        setShowParamsPopover={setShowParamsPopover}
        handleAspectRatioChange={handleAspectRatioChange}
        handleDurationChange={handleDurationChange}
        handleResolutionChange={handleResolutionChange}
        handleModelChange={handleModelChange}
        disabled={!prompt.trim() || loading || !currentModel}
        onGenerate={() => void handleGenerate(firstFrame, lastFrame)}
      />
    </GeneratorComposer>,
    document.body,
  );
}
