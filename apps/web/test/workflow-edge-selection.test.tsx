import { useEdgeBoxSelection } from "@/components/workflow/hooks/use-edge-box-selection";
import { edgeIntersectsRect } from "@/components/workflow/utils/edge-selection";
import { act, cleanup, renderHook } from "@testing-library/react";
import {
  type Edge,
  ReactFlowProvider,
  useEdgesState,
  useStoreApi,
} from "@xyflow/react";
import { afterEach, describe, expect, it } from "vitest";

afterEach(cleanup);

function linePath(y = 50) {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.classList.add("react-flow__edge-path");
  Object.assign(path, {
    getBBox: () => ({ x: 0, y, width: 100, height: 0 }),
    getTotalLength: () => 100,
    getPointAtLength: (length: number) => ({ x: length, y }),
  });
  return path;
}

describe("workflow edge box selection", () => {
  it("selects line crossings even in thin boxes and rejects empty space inside curved bounds", () => {
    expect(
      edgeIntersectsRect(
        linePath(),
        { x: 11.2, y: 49, width: 0.1, height: 2 },
        0.2,
      ),
    ).toBe(true);
    expect(
      edgeIntersectsRect(linePath(), { x: 10, y: 51, width: 10, height: 1 }, 2),
    ).toBe(false);
    const curve = linePath();
    Object.assign(curve, {
      getBBox: () => ({ x: 0, y: 0, width: 100, height: 100 }),
      getPointAtLength: (length: number) => ({
        x: length,
        y: (length - 50) ** 2 / 25,
      }),
    });
    expect(
      edgeIntersectsRect(curve, { x: 45, y: 80, width: 10, height: 10 }, 1),
    ).toBe(false);
    expect(
      edgeIntersectsRect(curve, { x: 45, y: 0, width: 10, height: 5 }, 1),
    ).toBe(true);
  });

  it("selects standalone edges during dragging after pan and zoom, and clears them when the box moves away", () => {
    const domNode = document.createElement("div");
    const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
    group.classList.add("react-flow__edge");
    group.dataset.id = "edge";
    group.append(linePath());
    domNode.append(group);
    const secondGroup = group.cloneNode() as SVGGElement;
    secondGroup.dataset.id = "edge-2";
    secondGroup.append(linePath(52));
    domNode.append(secondGroup);
    const initial: Edge[] = [
      { id: "edge", source: "source", target: "target" },
      { id: "edge-2", source: "other-source", target: "other-target" },
      { id: "locked", source: "source", target: "target", selectable: false },
    ];
    const { result } = renderHook(
      () => {
        const [edges, setEdges] = useEdgesState(initial);
        useEdgeBoxSelection(setEdges);
        return { edges, store: useStoreApi() };
      },
      { wrapper: ReactFlowProvider },
    );
    act(() =>
      result.current.store.setState({
        domNode,
        transform: [20, 30, 2],
        userSelectionActive: true,
        userSelectionRect: {
          x: 110,
          y: 125,
          width: 20,
          height: 10,
          startX: 45,
          startY: 47.5,
        },
      }),
    );
    expect(
      result.current.edges
        .filter((edge) => edge.selected)
        .map((edge) => edge.id),
    ).toEqual(["edge", "edge-2"]);
    act(() =>
      result.current.store.setState({
        userSelectionRect: {
          x: 110,
          y: 140,
          width: 20,
          height: 10,
          startX: 45,
          startY: 55,
        },
      }),
    );
    expect(result.current.edges.some((edge) => edge.selected)).toBe(false);
    act(() =>
      result.current.store.getState().setNodes([
        {
          id: "source",
          data: {},
          position: { x: 45, y: 55 },
          width: 10,
          height: 10,
        },
      ]),
    );
    act(() =>
      result.current.store.setState({
        userSelectionRect: {
          x: 110,
          y: 140,
          width: 20,
          height: 10,
          startX: 45,
          startY: 55,
        },
      }),
    );
    expect(
      result.current.edges
        .filter((edge) => edge.selected)
        .map((edge) => edge.id),
    ).toEqual(["edge"]);
    act(() =>
      result.current.store.setState({
        userSelectionActive: false,
        userSelectionRect: null,
      }),
    );
    expect(result.current.edges[0]?.selected).toBe(true);
  });
});
