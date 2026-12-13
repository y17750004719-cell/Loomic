import {
  AGENT_BOT_POSITION_STORAGE_KEY,
  readStoredBotPosition,
  resolveClampedBotPosition,
  toStoredBotPosition,
  writeStoredBotPosition,
} from "@/components/canvas/agent-bot-position";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("agent bot viewport position", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it("uses the default safe top right and clamps to a narrow viewport", () => {
    expect(
      resolveClampedBotPosition(null, { width: 1440, height: 900 }),
    ).toEqual({ x: 1345, y: 49 });
    const narrow = resolveClampedBotPosition(null, {
      width: 320,
      height: 480,
      rightInset: 250,
    });
    expect(narrow).toEqual({ x: 39, y: 49 });
  });

  it("stores edge anchored preferences against the full viewport", () => {
    const bounds = { width: 1440, height: 900 };
    const position = resolveClampedBotPosition(null, bounds);
    const stored = toStoredBotPosition(position, bounds);
    expect(
      resolveClampedBotPosition(stored, { ...bounds, rightInset: 600 }).x,
    ).toBe(745);
    expect(resolveClampedBotPosition(stored, bounds)).toEqual(position);
    expect(
      toStoredBotPosition(position, { ...bounds, rightInset: 600 }),
    ).toEqual(stored);
  });

  it("does not store a chat-clamped projection as the preferred location", () => {
    const closed = { width: 1440, height: 900 };
    const open = { ...closed, rightInset: 600 };
    const preferred = { x: 1260, y: 200 };
    const stored = toStoredBotPosition(preferred, closed);
    expect(resolveClampedBotPosition(stored, open)).toEqual({ x: 745, y: 200 });
    expect(resolveClampedBotPosition(stored, closed)).toEqual(preferred);
    expect(toStoredBotPosition(preferred, open)).toEqual(stored);
  });

  it("leaves a non-overlapping preference in place and nudges only a collision", () => {
    const bounds = { width: 1380, height: 900 };
    const open = { ...bounds, rightInset: 600 };
    const safeMaximum = resolveClampedBotPosition(null, open).x;
    const noCollision = { x: 680, y: 200 };
    const nearBoundary = { x: 700, y: 200 };
    const partialCollision = { x: 790, y: 200 };
    expect(
      resolveClampedBotPosition(toStoredBotPosition(noCollision, bounds), open),
    ).toEqual(noCollision);
    expect(
      resolveClampedBotPosition(
        toStoredBotPosition(nearBoundary, bounds),
        open,
      ),
    ).toEqual({ x: safeMaximum, y: 200 });
    expect(
      resolveClampedBotPosition(
        toStoredBotPosition(partialCollision, bounds),
        open,
      ),
    ).toEqual({ x: safeMaximum, y: 200 });
  });

  it("preserves the existing stored-position shape", () => {
    const position = toStoredBotPosition(
      { x: 1260, y: 200 },
      { width: 1440, height: 900 },
    );
    expect(position).toEqual({
      anchorX: "right",
      offsetX: 124,
      anchorY: "top",
      offsetY: 200,
    });
    expect(Object.keys(position).sort()).toEqual(
      ["anchorX", "anchorY", "offsetX", "offsetY"].sort(),
    );
  });

  it("nudges away from the toolbar and tolerates storage failures", () => {
    const bounds = { width: 1440, height: 900 };
    const stored = toStoredBotPosition({ x: 700, y: 808 }, bounds);
    const toolbar = { left: 600, top: 820, right: 840, bottom: 890 };
    expect(resolveClampedBotPosition(stored, bounds).y).toBe(808);
    const point = resolveClampedBotPosition(stored, bounds, [toolbar]);
    expect(point.y + 56).toBeLessThanOrEqual(808);
    writeStoredBotPosition(
      toStoredBotPosition(point, { width: 1440, height: 900 }),
    );
    expect(readStoredBotPosition()).not.toBeNull();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() =>
      writeStoredBotPosition(
        toStoredBotPosition(point, { width: 1440, height: 900 }),
      ),
    ).not.toThrow();
    expect(localStorage.getItem(AGENT_BOT_POSITION_STORAGE_KEY)).not.toBeNull();
  });

  it("recalculates safe bounds when the avatar size changes", () => {
    const bounds = { width: 1440, height: 900, size: 88 };
    const point = resolveClampedBotPosition(null, bounds);
    expect(point).toEqual({ x: 1294, y: 75 });
    const stored = toStoredBotPosition(point, bounds);
    expect(resolveClampedBotPosition(stored, bounds)).toEqual(point);
  });

  it("keeps every supported size inside narrow physical container bounds", () => {
    for (const size of [44, 56, 72, 96]) {
      const bounds = { width: size + 9, height: size + 11, size };
      const point = resolveClampedBotPosition(
        { anchorX: "right", offsetX: 0, anchorY: "bottom", offsetY: 0 },
        bounds,
      );
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.x + size).toBeLessThanOrEqual(bounds.width);
      expect(point.y + size).toBeLessThanOrEqual(bounds.height);
    }
    expect(
      resolveClampedBotPosition(null, { width: 30, height: 20, size: 96 }),
    ).toEqual({
      x: 0,
      y: 0,
    });
  });

  it("finds the nearest position outside all exclusions and keeps a safe fallback", () => {
    const bounds = { width: 400, height: 300, size: 56 };
    const exclusions = [
      { left: 0, top: 0, right: 400, bottom: 150 },
      { left: 0, top: 150, right: 300, bottom: 300 },
    ];
    const point = resolveClampedBotPosition(null, bounds, exclusions);
    expect(point.x).toBeGreaterThanOrEqual(300);
    expect(point.y).toBeGreaterThanOrEqual(150);
    expect(point.x + 56).toBeLessThanOrEqual(bounds.width);
    expect(point.y + 56).toBeLessThanOrEqual(bounds.height);
    expect(
      exclusions.some(
        (rect) =>
          point.x < rect.right &&
          point.x + 56 > rect.left &&
          point.y < rect.bottom &&
          point.y + 56 > rect.top,
      ),
    ).toBe(false);

    const noLegalPoint = resolveClampedBotPosition(null, bounds, [
      { left: 0, top: 0, right: 400, bottom: 300 },
    ]);
    expect(noLegalPoint.x).toBeGreaterThanOrEqual(0);
    expect(noLegalPoint.y).toBeGreaterThanOrEqual(0);
    expect(noLegalPoint.x + 56).toBeLessThanOrEqual(bounds.width);
    expect(noLegalPoint.y + 56).toBeLessThanOrEqual(bounds.height);
  });

  it("round-trips a custom top-left position without shifting it", () => {
    const bounds = { width: 820, height: 700, size: 96 };
    const point = { x: 100, y: 124 };
    expect(
      resolveClampedBotPosition(toStoredBotPosition(point, bounds), bounds),
    ).toEqual(point);
  });
});
