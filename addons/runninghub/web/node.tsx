"use client";
import { type Node, type NodeProps, useNodeConnections } from "@xyflow/react";
import { useEffect } from "react";
import { manifest, workflowNodeDescriptor } from "../addon.js";
import {
  type Definition,
  type Values,
  isMedia,
  validateFieldValue,
} from "../workflow.js";
import {
  preferredRunningHubOutput,
  runRunningHubNode,
  settleRunningHubJob,
  useRunningHubCanvas,
} from "./canvas.js";
import type {
  RunningHubCanvasHost,
  RunningHubCanvasState,
  RunningHubCanvasNode as RunningHubNodeRecord,
} from "./host.js";
import { WorkflowNode, type WorkflowNodeFormProps } from "./node-form.js";

type RunningHubNodeData = WorkflowNodeFormProps["data"];
type RunningHubNode = Node<RunningHubNodeData>;

export function RunningHubCanvasNode({
  id,
  data,
  host,
  canvasState,
  canvasUi,
}: NodeProps<RunningHubNode> & {
  host: RunningHubCanvasHost;
  canvasState: RunningHubCanvasState;
  canvasUi: WorkflowNodeFormProps["canvasUi"];
}) {
  const ctx = { ...host, ...canvasState };
  const links = useNodeConnections({ id, handleType: "target" });
  const outgoing = useNodeConnections({ id, handleType: "source" });
  const output = data.outputs?.find((item) => item.id === data.currentOutputId);
  const fallbackOutputId =
    !output && !data.jobId && data.outputs
      ? preferredRunningHubOutput(data.outputs)?.id
      : undefined;
  const { updateNodeData } = host;
  useEffect(() => {
    if (fallbackOutputId) {
      updateNodeData(id, { currentOutputId: fallbackOutputId });
    }
  }, [fallbackOutputId, id, updateNodeData]);
  const incompatible =
    outgoing.length > 0 && output && !output.mimeType.startsWith("image/");

  function choose(definition: Definition) {
    const kept = definition.fields.filter(
      (field) =>
        data.definitionId === definition.id &&
        data.workflowFields?.some(
          (old) =>
            old.slotId === field.slotId &&
            old.classType === field.classType &&
            old.kind === field.kind,
        ),
    );
    const slots = new Set(kept.filter(isMedia).map((field) => field.slotId));
    const dropped = links.some((link) => !slots.has(link.targetHandle ?? ""));
    const inputs = Object.fromEntries(
      kept.flatMap((field) => {
        const value = data.inputs?.[field.slotId];
        if (value === undefined) return [];
        try {
          validateFieldValue(field, value);
          return [[field.slotId, value]];
        } catch {
          return [];
        }
      }),
    );
    ctx.setWorkflowSlots(id, slots);
    ctx.updateNodeData(id, {
      definitionId: definition.id,
      revision: definition.revision,
      label: definition.name,
      workflowFields: definition.fields,
      inputs,
      error: dropped ? "字段已更改，请重新连接受影响的输入。" : undefined,
    });
  }

  return (
    <WorkflowNode
      id={id}
      data={data}
      canvasUi={canvasUi}
      definitions={ctx.workflows}
      enabled={ctx.workflowEnabled}
      notice={
        ctx.workflowNotice ??
        (incompatible
          ? "已有连线需要图片，请选择图片结果或断开连线。"
          : undefined)
      }
      images={host.availableImages}
      incoming={host.resolveIncomingValues(id, true)}
      connected={Object.fromEntries(
        links.map((link) => [
          link.targetHandle ?? "",
          ctx.workflowSourceLabel(link.source) ?? "上游素材",
        ]),
      )}
      choose={choose}
      change={(inputs: Values) => ctx.updateNodeData(id, { inputs })}
      changePrompt={(prompt) => ctx.updateNodeData(id, { prompt })}
      run={() => ctx.runNode(id)}
      cancel={() => ctx.cancelWorkflow(id, data.jobId)}
    />
  );
}

export const nodePlugin = {
  manifest,
  type: workflowNodeDescriptor.type,
  menuLabel: "RunningHub 工作流",
  menuIconSrc: new URL("./runninghub.svg", import.meta.url).href,
  initialData: () => ({ label: "RunningHub 工作流", status: "idle" as const }),
  component: RunningHubCanvasNode,
  canvasFrame: "generation",
  descriptor: workflowNodeDescriptor,
  canvasExtension: {
    useCanvasContext(host: unknown) {
      return useRunningHubCanvas(host as RunningHubCanvasHost);
    },
    runNode(host: unknown, node: unknown) {
      return runRunningHubNode(host, node);
    },
    settleJob(host: unknown, nodeId: string, job: unknown, terminal: boolean) {
      return settleRunningHubJob(host, nodeId, job, terminal);
    },
    hasPendingRun(node: unknown) {
      return Boolean((node as RunningHubNodeRecord).data.runKey);
    },
  },
  isEnabled(context: unknown) {
    return (context as RunningHubCanvasState).toolsEnabled;
  },
} as const;
