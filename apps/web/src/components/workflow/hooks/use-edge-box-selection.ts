import { type Edge, useReactFlow, useStoreApi } from "@xyflow/react";
import { type Dispatch, type SetStateAction, useEffect } from "react";
import { edgeIntersectsRect } from "../utils/edge-selection";

export function useEdgeBoxSelection(
  setEdges: Dispatch<SetStateAction<Edge[]>>,
) {
  const store = useStoreApi();
  const { getIntersectingNodes } = useReactFlow();
  useEffect(
    () =>
      store.subscribe((state, previous) => {
        const rect = state.userSelectionRect;
        if (
          !state.userSelectionActive ||
          !rect ||
          rect === previous.userSelectionRect
        )
          return;
        const [x, y, zoom] = state.transform;
        const flowRect = {
          x: (rect.x - x) / zoom,
          y: (rect.y - y) / zoom,
          width: rect.width / zoom,
          height: rect.height / zoom,
        };
        const nodeIds = new Set(
          getIntersectingNodes(flowRect, true)
            .filter((node) => node.selectable !== false && !node.hidden)
            .map((node) => node.id),
        );
        const edgeIds = new Set<string>();
        for (const element of state.domNode?.querySelectorAll<SVGGElement>(
          ".react-flow__edge",
        ) ?? []) {
          const path = element.querySelector<SVGPathElement>(
            ".react-flow__edge-path",
          );
          if (
            path &&
            edgeIntersectsRect(path, flowRect, zoom) &&
            element.dataset.id
          ) {
            edgeIds.add(element.dataset.id);
          }
        }
        setEdges((edges) =>
          edges.map((edge) => {
            const selected =
              edge.selectable !== false &&
              !edge.hidden &&
              (edgeIds.has(edge.id) ||
                nodeIds.has(edge.source) ||
                nodeIds.has(edge.target));
            return !!edge.selected === selected ? edge : { ...edge, selected };
          }),
        );
      }),
    [store, setEdges, getIntersectingNodes],
  );
}
