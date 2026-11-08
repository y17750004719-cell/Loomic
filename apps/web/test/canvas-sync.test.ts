import { expect, it } from "vitest";
import {
  canvasSceneElements,
  mergeCanvasElements,
  sameCanvasElements,
} from "../src/lib/canvas-sync";
import type { ExcalidrawElement } from "../src/lib/excalidraw-types";

const element = (id: string, version = 1): ExcalidrawElement => ({
  id,
  type: "image",
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  version,
});

it("adds completed jobs while keeping unsaved edits, new elements and deletions", () => {
  const saved = [element("edited"), element("deleted"), element("untouched")];
  const local = [
    element("edited", 2),
    element("drawing"),
    element("untouched"),
  ];
  const remote = [...saved, element("job-1"), element("job-2")];
  const merged = mergeCanvasElements(saved, local, remote);
  expect(merged.map(({ id }) => id)).toEqual([
    "edited",
    "untouched",
    "job-1",
    "job-2",
    "drawing",
  ]);
  expect(merged[0]?.version).toBe(2);
  expect(sameCanvasElements(merged, remote)).toBe(false);
  expect(mergeCanvasElements(remote, merged, remote)).toEqual(merged);
});

it("accepts server edits and removals for locally unchanged elements", () => {
  const saved = [element("updated"), element("removed")];
  const remote = [element("updated", 2), element("job")];
  expect(mergeCanvasElements(saved, saved, remote)).toEqual(remote);
});

it("restores stored connections before synchronizing the scene", () => {
  const connection = {
    id: "wire",
    fromElementId: "source",
    toElementId: "target",
    dataType: "image",
  };
  const remote = canvasSceneElements({
    elements: [element("source"), element("target"), element("job")],
    connections: [connection],
  });
  const local = canvasSceneElements({
    elements: [element("source"), element("target")],
    connections: [connection],
  });
  const merged = mergeCanvasElements(local, local, remote);
  expect(merged[0]?.customData?.connections).toEqual([connection]);
});
