import type { Edge } from "@xyflow/react";
import type { Definition } from "../workflow.js";

export type RunningHubCanvasNode = {
  id: string;
  type?: string;
  data: {
    label?: string;
    status?: string;
    jobId?: string;
    runKey?: string;
    definitionId?: string;
    revision?: number;
    workflowFields?: import("../workflow.js").Field[];
    inputs?: import("../workflow.js").Values;
    outputs?: {
      id: string;
      assetId: string;
      width: number;
      height: number;
      mimeType: string;
      createdAt: string;
      jobId: string;
      durationSeconds?: number;
      providerMetadata?: Record<string, unknown>;
      sourceModel?: string;
      providerOptions?: Record<string, unknown>;
      imageUrl?: string;
      videoUrl?: string;
    }[];
    currentOutputId?: string;
    resultNotice?: string;
    error?: string;
  };
};

export type RunningHubCanvasHost = {
  accessToken: string;
  canvas: { id: string; projectId: string };
  nodesRef: { current: RunningHubCanvasNode[] };
  edgesRef: { current: Edge[] };
  setEdges: (update: (edges: Edge[]) => Edge[]) => void;
  updateNodeData(nodeId: string, patch: Record<string, unknown>): void;
  cancelJob(jobId: string): Promise<void>;
  availableImages: {
    assetId: string;
    label: string;
    imageUrl?: string | undefined;
  }[];
  runNode(nodeId: string): void | Promise<void>;
  selectOutput(nodeId: string, outputId: string): void;
  persistNow(): Promise<void>;
  sanitizeErrorMessage(error: unknown, fallback: string): string;
  resolveIncomingValues(
    nodeId: string,
    allowMissing?: boolean,
  ): Record<string, string>;
};

export type RunningHubCanvasState = {
  workflows: Definition[];
  workflowEnabled: boolean;
  toolsEnabled: boolean;
  workflowNotice?: string | undefined;
  workflowSourceLabel(id: string): string;
  setWorkflowSlots(id: string, retained: Set<string>): void;
  cancelWorkflow(id: string, jobId?: string): Promise<void>;
};

export type RunningHubCanvasContext = RunningHubCanvasHost &
  RunningHubCanvasState;
