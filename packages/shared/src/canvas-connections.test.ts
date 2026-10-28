import { describe, expect, it } from "vitest";
import {
  type ElementConnection,
  getCanvasConnections,
  getCanvasConnectionsError,
  getElementConnectionError,
  getElementPorts,
  mediaConnectionData,
} from "./canvas-connections.js";
import { canvasContentSchema } from "./contracts.js";

const elements = [
  { id: "a", type: "image" },
  { id: "b", type: "rectangle", customData: { type: "image-generator" } },
  { id: "c", type: "rectangle", customData: { type: "video-generator" } },
];
const edge: ElementConnection = {
  id: "ab",
  fromElementId: "a",
  toElementId: "b",
  dataType: "image",
};

describe("native canvas connections", () => {
  it("round-trips scene connections and accepts canvases without connections", () => {
    expect(canvasContentSchema.parse({}).elements).toEqual([]);
    const content = { elements, appState: {}, files: {}, connections: [edge] };
    expect(canvasContentSchema.parse(content)).toEqual(content);
    for (const connection of [
      { ...edge, dataType: "invalid" },
      { ...edge, toElementId: "missing" },
      { ...edge, id: "" },
    ]) {
      expect(
        canvasContentSchema.safeParse({ ...content, connections: [connection] })
          .success,
      ).toBe(false);
    }
  });

  it("enables old media and generator elements while honoring explicit port settings", () => {
    expect(getElementPorts(elements[0] ?? {})).toEqual(
      mediaConnectionData("image"),
    );
    expect(getElementPorts(elements[1] ?? {})).toEqual(
      mediaConnectionData("image"),
    );
    expect(getElementPorts(elements[2] ?? {})).toEqual(
      mediaConnectionData("video"),
    );
    expect(
      getElementPorts({
        type: "embeddable",
        link: "https://cdn.test/video.MP4?q=1",
      }),
    ).toEqual(mediaConnectionData("video"));
    expect(getElementPorts({ type: "rectangle" })).toEqual({});
    expect(getElementPorts({ type: "image", isDeleted: true })).toEqual({});
    expect(
      getElementPorts({
        type: "image",
        customData: { connectionEnabled: false },
      }),
    ).toEqual({});
    expect(
      getElementPorts({
        type: "rectangle",
        customData: {
          connectionEnabled: true,
          outputPort: { type: "output", dataType: "text" },
          inputPort: { type: "output", dataType: "text" },
        },
      }),
    ).toEqual({
      connectionEnabled: true,
      outputPort: { type: "output", dataType: "text" },
    });
  });

  it("rejects self-links, deleted endpoints, wrong types, duplicates, and cycles", () => {
    expect(getElementConnectionError(edge, elements, [])).toBeNull();
    expect(
      getElementConnectionError({ ...edge, toElementId: "a" }, elements, []),
    ).toContain("自身");
    expect(
      getElementConnectionError(
        edge,
        [{ ...elements[0], isDeleted: true }, ...elements.slice(1)],
        [],
      ),
    ).toContain("不存在");
    expect(
      getElementConnectionError({ ...edge, fromElementId: "c" }, elements, []),
    ).toContain("不匹配");
    expect(
      getElementConnectionError({ ...edge, id: "duplicate" }, elements, [edge]),
    ).toContain("已存在");
    expect(
      getCanvasConnectionsError(elements, [
        edge,
        { ...edge, id: "ba", fromElementId: "b", toElementId: "a" },
      ]),
    ).toContain("循环");
  });

  it("hides connections to deleted components and recovers them when deletion is undone", () => {
    const source = { ...elements[0], customData: { connections: [edge] } };
    expect(getCanvasConnections([source, ...elements.slice(1)])).toEqual([
      edge,
    ]);
    expect(
      getCanvasConnections([source, { ...elements[1], isDeleted: true }]),
    ).toEqual([]);
    expect(getCanvasConnections([source, ...elements.slice(1)])).toEqual([
      edge,
    ]);
    expect(
      getCanvasConnections([{ ...source, id: "copy" }, ...elements.slice(1)]),
    ).toEqual([]);
    expect(
      getCanvasConnections([
        { ...source, customData: { connections: [null, { id: "bad" }] } },
      ]),
    ).toEqual([]);
  });
});
