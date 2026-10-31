"use client";

import {
  type ElementConnection,
  getElementConnectionError,
  getElementPorts,
} from "@loomic/shared";
import { Scissors as ScissorsIcon } from "lucide-react";
import { memo, useEffect, useId, useMemo, useRef, useState } from "react";
import type {
  ExcalidrawAppState,
  ExcalidrawElement,
} from "../lib/excalidraw-types";

type ViewState = Pick<
  ExcalidrawAppState,
  "zoom" | "scrollX" | "scrollY" | "selectionElement" | "selectedElementIds"
>;
type Point = [number, number];
type Curve = [Point, Point, Point, Point];
type Box = { left: number; top: number; right: number; bottom: number };
const NORMAL_COLOR = "text-[#565b63] dark:text-[#9399a3]";
const SELECTED_COLOR = "text-[#454b53] dark:text-[#a5aab3]";
const PORT_OFFSET_PX = 20;
const PORT_REVEAL_DISTANCE_PX = 32;

function curvePoints([x1, y1]: Point, [x2, y2]: Point): Curve {
  const bend = Math.max(40, Math.abs(x2 - x1) / 3);
  return [
    [x1, y1],
    [x1 + bend, y1],
    [x2 - bend, y2],
    [x2, y2],
  ];
}

function curveIntersectsBox(points: Curve, box: Box): boolean {
  const left = Math.min(...points.map(([x]) => x));
  const right = Math.max(...points.map(([x]) => x));
  const top = Math.min(...points.map(([, y]) => y));
  const bottom = Math.max(...points.map(([, y]) => y));
  if (
    right < box.left ||
    left > box.right ||
    bottom < box.top ||
    top > box.bottom
  )
    return false;
  if (
    (left >= box.left &&
      right <= box.right &&
      top >= box.top &&
      bottom <= box.bottom) ||
    Math.max(right - left, bottom - top) < 0.5
  )
    return true;
  const midpoint = (a: Point, b: Point): Point => [
    (a[0] + b[0]) / 2,
    (a[1] + b[1]) / 2,
  ];
  const [a, b, c, d] = points;
  const ab = midpoint(a, b);
  const bc = midpoint(b, c);
  const cd = midpoint(c, d);
  const abc = midpoint(ab, bc);
  const bcd = midpoint(bc, cd);
  const middle = midpoint(abc, bcd);
  return (
    curveIntersectsBox([a, ab, abc, middle], box) ||
    curveIntersectsBox([middle, bcd, cd, d], box)
  );
}

export function getPortScreenPosition(
  element: ExcalidrawElement,
  port: "input" | "output",
  view: ViewState,
): Point {
  const angle = typeof element.angle === "number" ? element.angle : 0;
  const dx =
    (port === "input" ? -1 : 1) *
    (element.width / 2 + PORT_OFFSET_PX / view.zoom.value);
  return [
    (element.x + element.width / 2 + dx * Math.cos(angle) + view.scrollX) *
      view.zoom.value,
    (element.y + element.height / 2 + dx * Math.sin(angle) + view.scrollY) *
      view.zoom.value,
  ];
}

function curve(from: Point, to: Point) {
  const [a, b, c, d] = curvePoints(from, to);
  return `M ${a.join(" ")} C ${b.join(" ")}, ${c.join(" ")}, ${d.join(" ")}`;
}

function isNearElement(
  point: Point,
  element: ExcalidrawElement,
  view: ViewState,
): boolean {
  const zoom = view.zoom.value;
  const dx = point[0] - (element.x + element.width / 2 + view.scrollX) * zoom;
  const dy = point[1] - (element.y + element.height / 2 + view.scrollY) * zoom;
  const angle = typeof element.angle === "number" ? element.angle : 0;
  return (
    Math.abs(dx * Math.cos(angle) + dy * Math.sin(angle)) <=
      (element.width * zoom) / 2 + PORT_REVEAL_DISTANCE_PX &&
    Math.abs(-dx * Math.sin(angle) + dy * Math.cos(angle)) <=
      (element.height * zoom) / 2 + PORT_REVEAL_DISTANCE_PX
  );
}

export const CanvasConnectionOverlay = memo(function CanvasConnectionOverlay({
  elements,
  connections,
  appState,
  onConnectionCreate,
  onConnectionsDelete,
  onConnectionSelect,
}: {
  elements: readonly ExcalidrawElement[];
  connections: readonly ElementConnection[];
  appState: ViewState;
  onConnectionCreate: (connection: ElementConnection) => void;
  onConnectionsDelete: (ids: readonly string[]) => void;
  onConnectionSelect: (additive: boolean) => void;
}) {
  const instructionsId = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [hoveredConnectionId, setHoveredConnectionId] = useState<string | null>(
    null,
  );
  const hoverPointerRef = useRef<Point | null>(null);
  const [hoveredElementIds, setHoveredElementIds] = useState<Set<string>>(
    new Set(),
  );
  const selectedIdsRef = useRef(selectedIds);
  selectedIdsRef.current = selectedIds;
  const boxBaseRef = useRef<Set<string>>(new Set());
  const [drag, setDrag] = useState<{
    sourceId: string;
    pointerId: number | null;
    point: Point;
  } | null>(null);
  const ports = useMemo(
    () =>
      new Map(
        elements
          .filter((element) => !element.isDeleted)
          .map((element) => [
            element.id,
            {
              element,
              ...getElementPorts(element),
              input: getPortScreenPosition(element, "input", appState),
              output: getPortScreenPosition(element, "output", appState),
            },
          ]),
      ),
    [elements, appState],
  );
  const sourceId = drag?.sourceId;
  const pointerId = drag?.pointerId;
  const source = sourceId ? ports.get(sourceId) : undefined;

  useEffect(() => {
    const svg = svgRef.current;
    const canvas = svg?.parentElement;
    if (!svg || !canvas) return;
    const clear = () => {
      hoverPointerRef.current = null;
      setHoveredElementIds((current) => (current.size ? new Set() : current));
    };
    if (sourceId) {
      clear();
      return;
    }
    const refresh = () => {
      const pointer = hoverPointerRef.current;
      if (!pointer) return;
      const rect = svg.getBoundingClientRect();
      const point: Point = [pointer[0] - rect.left, pointer[1] - rect.top];
      const next = new Set<string>();
      for (const [id, port] of ports) {
        if (
          !port.element.locked &&
          (port.inputPort || port.outputPort) &&
          isNearElement(point, port.element, appState)
        )
          next.add(id);
      }
      setHoveredElementIds((current) =>
        current.size === next.size && [...current].every((id) => next.has(id))
          ? current
          : next,
      );
    };
    const move = (event: PointerEvent) => {
      if (
        event.pointerType === "touch" ||
        event.buttons !== 0 ||
        !(event.target instanceof Element) ||
        (!event.target.closest("canvas") && !svg.contains(event.target))
      ) {
        clear();
        return;
      }
      hoverPointerRef.current = [event.clientX, event.clientY];
      refresh();
    };
    refresh();
    canvas.addEventListener("pointermove", move, true);
    canvas.addEventListener("pointerleave", clear);
    window.addEventListener("blur", clear);
    return () => {
      canvas.removeEventListener("pointermove", move, true);
      canvas.removeEventListener("pointerleave", clear);
      window.removeEventListener("blur", clear);
    };
  }, [ports, appState, sourceId]);

  const selectConnection = (id: string, additive: boolean) => {
    onConnectionSelect(additive);
    setSelectedIds((current) => {
      if (!additive) return new Set([id]);
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const deleteConnection = (id: string) => {
    setHoveredConnectionId(null);
    setSelectedIds((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      return next;
    });
    onConnectionsDelete([id]);
  };

  useEffect(() => {
    const available = new Set(
      connections
        .filter(
          (connection) =>
            ports.has(connection.fromElementId) &&
            ports.has(connection.toElementId),
        )
        .map((connection) => connection.id),
    );
    setSelectedIds((current) =>
      [...current].every((id) => available.has(id))
        ? current
        : new Set([...current].filter((id) => available.has(id))),
    );
  }, [connections, ports]);

  useEffect(() => {
    const selection = appState.selectionElement;
    if (!selection) return;
    const x1 = (selection.x + appState.scrollX) * appState.zoom.value;
    const y1 = (selection.y + appState.scrollY) * appState.zoom.value;
    const x2 = x1 + selection.width * appState.zoom.value;
    const y2 = y1 + selection.height * appState.zoom.value;
    const box = {
      left: Math.min(x1, x2),
      right: Math.max(x1, x2),
      top: Math.min(y1, y2),
      bottom: Math.max(y1, y2),
    };
    const next = new Set(boxBaseRef.current);
    for (const connection of connections) {
      const from = ports.get(connection.fromElementId);
      const to = ports.get(connection.toElementId);
      if (
        from &&
        to &&
        curveIntersectsBox(curvePoints(from.output, to.input), box)
      )
        next.add(connection.id);
    }
    setSelectedIds(next);
  }, [appState, connections, ports]);

  useEffect(() => {
    const pointerDown = (event: PointerEvent) => {
      if (
        event.button !== 0 ||
        !(event.target instanceof Node) ||
        svgRef.current?.contains(event.target)
      )
        return;
      const onCanvas =
        event.target instanceof Element && event.target.closest("canvas");
      boxBaseRef.current =
        onCanvas && event.shiftKey ? new Set(selectedIds) : new Set();
      if (!onCanvas || !event.shiftKey)
        setSelectedIds((current) => (current.size ? new Set() : current));
    };
    const keyDown = (event: KeyboardEvent) => {
      if (
        !selectedIdsRef.current.size ||
        !(event.target instanceof Node) ||
        !svgRef.current?.parentElement?.contains(event.target)
      )
        return;
      if (
        event.target instanceof Element &&
        event.target.closest(
          'input, textarea, select, [contenteditable]:not([contenteditable="false"])',
        )
      )
        return;
      if (event.key === "Escape") {
        event.stopPropagation();
        onConnectionSelect(false);
        setSelectedIds(new Set());
        if (document.activeElement instanceof SVGElement)
          document.activeElement.blur();
      } else if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        event.stopPropagation();
        const ids = [...selectedIdsRef.current];
        selectedIdsRef.current = new Set();
        setSelectedIds(selectedIdsRef.current);
        onConnectionsDelete(ids);
      }
    };
    document.addEventListener("pointerdown", pointerDown, true);
    document.addEventListener("keydown", keyDown, true);
    return () => {
      document.removeEventListener("pointerdown", pointerDown, true);
      document.removeEventListener("keydown", keyDown, true);
    };
  }, [selectedIds, onConnectionsDelete, onConnectionSelect]);

  const connect = (fromElementId: string, toElementId: string) => {
    const output = ports.get(fromElementId)?.outputPort;
    if (!output) return;
    const connection: ElementConnection = {
      id: crypto.randomUUID(),
      fromElementId,
      toElementId,
      dataType: output.dataType,
    };
    if (!getElementConnectionError(connection, elements, connections))
      onConnectionCreate(connection);
    setDrag(null);
  };

  useEffect(() => {
    if (!sourceId) return;
    if (!source?.outputPort || source.element.locked) {
      setDrag(null);
      return;
    }
    const dataType = source.outputPort.dataType;
    const cancel = () => setDrag(null);
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        cancel();
      }
    };
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      setDrag((current) =>
        current
          ? {
              ...current,
              point: [event.clientX - rect.left, event.clientY - rect.top],
            }
          : null,
      );
    };
    const release = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      const svg = svgRef.current;
      if (!svg) {
        cancel();
        return;
      }
      const rect = svg.getBoundingClientRect();
      let distance = 20;
      let target: string | undefined;
      const connectionId = crypto.randomUUID();
      for (const [id, port] of ports) {
        const candidate: ElementConnection = {
          id: connectionId,
          fromElementId: sourceId,
          toElementId: id,
          dataType,
        };
        if (port.element.locked || port.inputPort?.dataType !== dataType)
          continue;
        const next = Math.hypot(
          event.clientX - rect.left - port.input[0],
          event.clientY - rect.top - port.input[1],
        );
        if (
          next < distance &&
          !getElementConnectionError(candidate, elements, connections)
        ) {
          distance = next;
          target = id;
        }
      }
      if (target)
        onConnectionCreate({
          id: connectionId,
          fromElementId: sourceId,
          toElementId: target,
          dataType,
        });
      cancel();
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("keydown", handleEscape);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("keydown", handleEscape);
      window.removeEventListener("blur", cancel);
    };
  }, [
    sourceId,
    pointerId,
    source,
    ports,
    elements,
    connections,
    onConnectionCreate,
  ]);

  return (
    <>
      <p id={instructionsId} className="sr-only">
        从输出点拖到同类型输入点连接，Escape 取消。键盘可按 Enter 选择输出点，再
        Tab 到输入点按 Enter 连接。单击或框选连线，Shift 点击可增减多选，按
        Delete 或 Backspace 直接删除，Escape 取消选中。
      </p>
      <svg
        ref={svgRef}
        aria-label="组件连接"
        className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-hidden"
      >
        <title>画布组件连接</title>
        {connections.map((connection) => {
          const from = ports.get(connection.fromElementId);
          const to = ports.get(connection.toElementId);
          if (!from || !to) return null;
          const selected = selectedIds.has(connection.id);
          const deleteVisible =
            selected || hoveredConnectionId === connection.id;
          const path = curve(from.output, to.input);
          const midpoint: Point = [
            (from.output[0] + to.input[0]) / 2,
            (from.output[1] + to.input[1]) / 2,
          ];
          return (
            <g
              key={connection.id}
              // biome-ignore lint/a11y/useSemanticElements: SVG paths require an SVG group with keyboard button semantics.
              role="button"
              tabIndex={0}
              aria-label={`选择连接 ${connection.id}`}
              aria-describedby={instructionsId}
              aria-keyshortcuts="Delete Backspace"
              aria-pressed={selected}
              className={`cursor-pointer outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 ${selected ? SELECTED_COLOR : NORMAL_COLOR}`}
              onPointerEnter={() => setHoveredConnectionId(connection.id)}
              onPointerLeave={() =>
                setHoveredConnectionId((current) =>
                  current === connection.id ? null : current,
                )
              }
              onPointerDown={(event) => event.stopPropagation()}
              onPointerUp={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                selectConnection(connection.id, event.shiftKey);
                event.currentTarget.focus();
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  event.stopPropagation();
                  selectConnection(connection.id, event.shiftKey);
                  event.currentTarget.focus();
                }
              }}
            >
              <path
                d={path}
                fill="none"
                stroke="transparent"
                strokeWidth={16}
                style={{ pointerEvents: "stroke" }}
              />
              <path
                d={path}
                fill="none"
                stroke="currentColor"
                strokeWidth={selected ? 4 : 3}
              />
              {deleteVisible && (
                <g
                  // biome-ignore lint/a11y/useSemanticElements: SVG groups provide the keyboard-accessible midpoint control.
                  role="button"
                  tabIndex={0}
                  aria-label={`删除连接 ${connection.id}`}
                  aria-describedby={instructionsId}
                  transform={`translate(${midpoint[0]} ${midpoint[1]})`}
                  className="cursor-pointer text-gray-500 outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 dark:text-gray-400"
                  style={{ pointerEvents: "all" }}
                  onPointerDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                  }}
                  onPointerUp={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    deleteConnection(connection.id);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    event.stopPropagation();
                    deleteConnection(connection.id);
                  }}
                >
                  <title>删除连接</title>
                  <circle
                    cx={0}
                    cy={0}
                    r={10}
                    fill="currentColor"
                    stroke="currentColor"
                    strokeWidth={1.5}
                  />
                  <ScissorsIcon
                    aria-hidden="true"
                    x={-7}
                    y={-7}
                    width={14}
                    height={14}
                    stroke="white"
                    strokeWidth={2}
                    style={{ pointerEvents: "none" }}
                  />
                </g>
              )}
            </g>
          );
        })}
        {[...ports.values()].flatMap((port) => {
          if (
            !appState.selectedElementIds?.[port.element.id] &&
            port.element.id !== sourceId &&
            (drag || !hoveredElementIds.has(port.element.id))
          ) {
            if (!drag || !source?.outputPort || port.element.locked) return [];
            if (
              drag.pointerId !== null &&
              !isNearElement(drag.point, port.element, appState)
            )
              return [];
            if (
              getElementConnectionError(
                {
                  id: instructionsId,
                  fromElementId: source.element.id,
                  toElementId: port.element.id,
                  dataType: source.outputPort.dataType,
                },
                elements,
                connections,
              )
            )
              return [];
          }
          return (["input", "output"] as const).map((type) => {
            const data = port[type === "input" ? "inputPort" : "outputPort"];
            if (!data || port.element.locked) return null;
            const [x, y] = port[type];
            return (
              <circle
                key={`${port.element.id}-${type}`}
                cx={x}
                cy={y}
                r={8}
                fill="currentColor"
                stroke="white"
                strokeWidth={2}
                role="button"
                tabIndex={0}
                aria-label={`${port.element.customData?.title ?? port.element.id} ${type === "input" ? "输入" : "输出"} ${data.dataType}`}
                aria-describedby={instructionsId}
                aria-pressed={type === "output" && sourceId === port.element.id}
                className={`cursor-crosshair outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 ${type === "output" && sourceId === port.element.id ? SELECTED_COLOR : NORMAL_COLOR}`}
                style={{ pointerEvents: "all", touchAction: "none" }}
                onPointerDown={(event) => {
                  event.stopPropagation();
                  event.preventDefault();
                  setSelectedIds(new Set());
                  event.currentTarget.focus();
                  if (type === "output" && event.button === 0)
                    setDrag({
                      sourceId: port.element.id,
                      pointerId: event.pointerId,
                      point: [x, y],
                    });
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  event.stopPropagation();
                  setSelectedIds(new Set());
                  if (type === "output")
                    setDrag({
                      sourceId: port.element.id,
                      pointerId: null,
                      point: [x, y],
                    });
                  else if (sourceId) connect(sourceId, port.element.id);
                }}
              />
            );
          });
        })}
        {drag && source && (
          <path
            aria-label="正在连接"
            d={curve(source.output, drag.point)}
            fill="none"
            stroke="currentColor"
            className={NORMAL_COLOR}
            strokeWidth={2}
            strokeDasharray="5 5"
          />
        )}
      </svg>
    </>
  );
});
