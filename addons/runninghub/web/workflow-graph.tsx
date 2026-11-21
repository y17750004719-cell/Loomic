"use client";

import "@xyflow/react/dist/style.css";
import { Background, Controls, Position, ReactFlow } from "@xyflow/react";
import { useMemo } from "react";
import type { Preview } from "../workflow.js";

export function WorkflowGraph({
  preview,
  selected,
  select,
}: {
  preview: Preview;
  selected: string | undefined;
  select: (id: string) => void;
}) {
  const layout = useMemo(() => {
    const nodes = [...preview.nodes].sort((a, b) =>
      a.id.localeCompare(b.id, undefined, { numeric: true }),
    );
    const remaining = new Map(nodes.map(({ id }) => [id, 0]));
    const outgoing = new Map<string, string[]>();
    const layers = new Map<string, number>();
    for (const { source, target } of preview.edges) {
      remaining.set(target, (remaining.get(target) ?? 0) + 1);
      const targets = outgoing.get(source) ?? [];
      targets.push(target);
      outgoing.set(source, targets);
    }
    const ready = nodes
      .filter(({ id }) => remaining.get(id) === 0)
      .map(({ id }) => id);
    for (const id of ready) {
      for (const target of outgoing.get(id) ?? []) {
        layers.set(
          target,
          Math.max(layers.get(target) ?? 0, (layers.get(id) ?? 0) + 1),
        );
        const count = (remaining.get(target) ?? 1) - 1;
        remaining.set(target, count);
        if (count === 0) ready.push(target);
      }
    }
    if (ready.length !== nodes.length) return;
    const rows = new Map<number, number>();
    return nodes.map(({ id, title, classType }) => {
      const column = layers.get(id) ?? 0;
      const row = rows.get(column) ?? 0;
      rows.set(column, row + 1);
      return {
        id,
        position: { x: 244 * column, y: 88 * row },
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        ariaLabel: `节点 #${id} ${title}`,
        data: {
          label: (
            <span className="block truncate" title={`${title} · ${classType}`}>
              <span className="block truncate font-mono text-xs text-muted-foreground">
                #{id}
              </span>
              {title}
            </span>
          ),
        },
      };
    });
  }, [preview]);
  const nodes = useMemo(
    () =>
      layout?.map((node) => ({
        ...node,
        style: {
          width: 180,
          textAlign: "left" as const,
          color: "var(--foreground)",
          background: node.id === selected ? "var(--accent)" : "var(--card)",
          borderColor:
            node.id === selected ? "var(--primary)" : "var(--border)",
        },
      })),
    [layout, selected],
  );
  const edges = useMemo(
    () =>
      preview.edges.map((edge) => ({
        ...edge,
        id: JSON.stringify([edge.source, edge.target]),
      })),
    [preview],
  );

  if (preview.graphUnavailable || !nodes?.length)
    return (
      <p className="grid h-full min-h-24 place-items-center px-3 text-sm text-muted-foreground">
        {preview.graphUnavailable
          ? "工作流太大，请用列表选择字段。"
          : "无法布局这张图，请用列表选择字段。"}
      </p>
    );

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      nodesFocusable={false}
      edgesFocusable={false}
      onNodeClick={(_, node) => select(node.id)}
      fitView
      fitViewOptions={{ maxZoom: 1, padding: 0.18 }}
      minZoom={0.05}
      aria-label="只读工作流图"
    >
      <Background color="var(--border)" gap={18} />
      <Controls showInteractive={false} aria-label="工作流图缩放" />
    </ReactFlow>
  );
}
