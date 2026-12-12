import type { ReactNode } from "react";

export const WORKFLOW_NODE_LABEL_HEIGHT = 20;
export const WORKFLOW_NODE_LABEL_GAP = 8;
export const WORKFLOW_NODE_LABEL_OFFSET =
  WORKFLOW_NODE_LABEL_HEIGHT + WORKFLOW_NODE_LABEL_GAP;
export const WORKFLOW_TOOLBAR_GAP = 8;

export function workflowToolbarAnchorTop(nodeTop: number, zoom: number) {
  const resizeClearance = WORKFLOW_NODE_LABEL_GAP * Math.max(0, 1 - zoom);
  return nodeTop - WORKFLOW_NODE_LABEL_OFFSET * zoom - resizeClearance;
}

export function WorkflowNodeLabel({
  icon,
  label,
  count,
  interactive = false,
  onClick,
  className,
}: {
  icon: ReactNode;
  label: string;
  count?: number;
  interactive?: boolean;
  onClick?: (() => void) | undefined;
  className?: string | undefined;
}) {
  const content = (
    <>
      {icon}
      <span className="min-w-0 truncate">{label}</span>
      {count !== undefined && (
        <span className="shrink-0 tabular-nums text-muted-foreground/80">
          {count}
        </span>
      )}
    </>
  );
  const classes = `workflow-node-external-label inline-flex items-center gap-1.5 text-xs font-medium leading-5 text-muted-foreground select-none ${onClick ? "pointer-events-auto" : "pointer-events-none"} ${className ?? ""}`;

  return interactive ? (
    <button
      type="button"
      data-node-external-label
      className={classes}
      onClick={onClick}
    >
      {content}
    </button>
  ) : (
    <div data-node-external-label className={classes}>
      {content}
    </div>
  );
}
