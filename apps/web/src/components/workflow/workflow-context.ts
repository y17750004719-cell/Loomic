import { createContext, useContext } from "react";
import type { WorkflowCanvasContextValue } from "./types";

export const WorkflowCanvasContext =
  createContext<WorkflowCanvasContextValue | null>(null);

export function useWorkflowCanvas() {
  const value = useContext(WorkflowCanvasContext);
  if (!value) throw new Error("Workflow canvas context is unavailable");
  return value;
}
