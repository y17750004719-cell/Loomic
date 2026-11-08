import {
  elementConnectionSchema,
  getCanvasConnections,
  stripElementConnections,
} from "@loomic/shared";
import { parseCanvasElements } from "./excalidraw-types";
import type { ExcalidrawElement } from "./excalidraw-types";

export function sameCanvasElements(
  left: readonly ExcalidrawElement[],
  right: readonly ExcalidrawElement[],
): boolean {
  const revision = (elements: readonly ExcalidrawElement[]) =>
    JSON.stringify(
      elements.map(({ id, version, versionNonce, updated, isDeleted }) => [
        id,
        version,
        versionNonce,
        updated,
        Boolean(isDeleted),
      ]),
    );
  return revision(left) === revision(right);
}

/** Keep edits since the last save while accepting server additions and removals. */
export function mergeCanvasElements(
  saved: readonly ExcalidrawElement[],
  local: readonly ExcalidrawElement[],
  remote: readonly ExcalidrawElement[],
): ExcalidrawElement[] {
  const baseline = new Map(saved.map((element) => [element.id, element]));
  const current = new Map(local.map((element) => [element.id, element]));
  const merged = remote.flatMap((element) => {
    const previous = baseline.get(element.id);
    const edited = current.get(element.id);
    current.delete(element.id);
    if (previous && !edited) return [];
    return [
      edited && (!previous || !sameCanvasElements([previous], [edited]))
        ? edited
        : element,
    ];
  });
  for (const element of current.values()) {
    const previous = baseline.get(element.id);
    if (!previous || !sameCanvasElements([previous], [element]))
      merged.push(element);
  }
  return merged;
}

export function canvasSceneElements(content: {
  elements?: unknown;
  connections?: unknown;
}): ExcalidrawElement[] {
  const elements = parseCanvasElements(content.elements);
  const connections = Array.isArray(content.connections)
    ? content.connections.flatMap((value) => {
        const parsed = elementConnectionSchema.safeParse(value);
        return parsed.success ? [parsed.data] : [];
      })
    : getCanvasConnections(elements);
  return parseCanvasElements(stripElementConnections(elements)).map(
    (element) => {
      const outgoing = connections.filter(
        (connection) => connection.fromElementId === element.id,
      );
      return outgoing.length
        ? {
            ...element,
            customData: { ...element.customData, connections: outgoing },
          }
        : element;
    },
  );
}
