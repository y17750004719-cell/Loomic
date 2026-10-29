import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getExecutor,
  registerExecutor,
} from "../features/jobs/job-executor.js";
import {
  MarketplaceError,
  getMarketplaceDetail,
  searchMarketplace,
} from "../features/skills/marketplace-service.js";
import {
  SkillImportError,
  detectImportSource,
  importFromGitHub,
  importSkillFromUrl,
  parseSkillManifest,
} from "../features/skills/skill-import-service.js";
import {
  BINDING_GAP,
  bumpVersion,
  coerceColor,
  computeEdgePoint,
  computeFixedPoint,
  createElementBase,
  ensureBoundElements,
  findElement,
  generateId,
  getElementCenter,
  measureTextWidth,
  shortLabel,
  validateBindings,
} from "./tools/canvas-element-helpers.js";
import { resolveAssetImages } from "./tools/resolve-asset-images.js";

afterEach(() => vi.unstubAllGlobals());

describe("canvas element helpers", () => {
  it("creates, labels, versions, and locates elements", () => {
    const element = createElementBase();
    expect(generateId()).toMatch(/^[a-z0-9]{1,20}$/);
    expect(element.version).toBe(1);
    const originalUpdated = element.updated;
    bumpVersion(element);
    expect(element.version).toBe(2);
    expect(element.versionNonce).toEqual(expect.any(Number));
    expect(element.updated).toBeGreaterThanOrEqual(originalUpdated as number);
    expect(
      shortLabel({ id: "t", type: "text", text: "A very long text value" }),
    ).toBe("text 'A very long text ...'");
    expect(shortLabel({ id: "r", type: "rectangle" })).toBe("rectangle(r)");
    expect(
      findElement(
        [
          { id: "a", isDeleted: false },
          { id: "b", isDeleted: true },
        ],
        "a",
      )?.id,
    ).toBe("a");
    expect(findElement([{ id: "a", isDeleted: true }], "a")).toBeUndefined();
  });

  it("handles text, colors, bindings, and arrow geometry", () => {
    expect(measureTextWidth("A汉", 10)).toBeCloseTo((0.65 + 1.05) * 10 * 1.15);
    expect(coerceColor(255, "#000000")).toBe("#0000ff");
    expect(coerceColor("#fff", "#000")).toBe("#fff");
    expect(coerceColor(null, "#000")).toBe("#000");
    const element: Record<string, unknown> = {};
    expect(ensureBoundElements(element)).toEqual([]);
    expect(ensureBoundElements(element)).toBe(element.boundElements);
    const shape = {
      height: 20,
      id: "shape",
      isDeleted: false,
      type: "rectangle",
      width: 40,
      x: 10,
      y: 20,
    };
    expect(getElementCenter(shape)).toEqual({ cx: 30, cy: 30 });
    expect(computeEdgePoint(shape, { x: 100, y: 30 }).x).toBeCloseTo(
      30 + 20 + BINDING_GAP,
    );
    expect(
      computeEdgePoint({ ...shape, type: "ellipse" }, { x: 100, y: 30 }).x,
    ).toBeCloseTo(30 + 20 + BINDING_GAP);
    expect(
      computeEdgePoint({ ...shape, type: "diamond" }, { x: 100, y: 30 }).x,
    ).toBeCloseTo(30 + 20 + BINDING_GAP);
    expect(computeEdgePoint(shape, { x: 30, y: 30 })).toEqual({ x: 30, y: 12 });
    expect(computeFixedPoint(shape, { ...shape, x: 100 })).toEqual([1, 0.5]);
    expect(computeFixedPoint(shape, { ...shape, y: 100 })).toEqual([0.5, 1]);
  });

  it("removes stale binding references and bumps changed elements", () => {
    const elements = [
      {
        boundElements: [{ id: "gone", type: "arrow" }],
        id: "live",
        isDeleted: false,
        version: 1,
      },
      {
        containerId: "gone",
        endBinding: { elementId: "gone" },
        id: "arrow",
        isDeleted: false,
        version: 1,
      },
      { id: "gone", isDeleted: true },
    ];
    validateBindings(elements);
    expect(elements[0]?.boundElements).toEqual([]);
    expect(elements[1]?.containerId).toBeNull();
    expect(elements[1]?.endBinding).toBeNull();
    expect(elements[0]?.version).toBeGreaterThan(1);
  });
});

describe("asset reference resolution", () => {
  it("prefers attachments, passes through URLs, and reports invalid refs", async () => {
    const result = await resolveAssetImages(
      [
        "attachment",
        "https://example.com/a.png",
        "data:image/png;base64,AA",
        "not-an-id",
      ],
      { attachment: "data:image/png;base64,BB" },
      undefined,
    );
    expect(result.resolved).toEqual([
      "data:image/png;base64,BB",
      "https://example.com/a.png",
      "data:image/png;base64,AA",
    ]);
    expect(result.errors[0]?.assetId).toBe("not-an-id");
  });

  it("resolves UUID assets through storage and reports missing clients", async () => {
    const id = "00000000-0000-0000-0000-000000000010";
    const client = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn(async () => ({
              data: {
                bucket: "project-assets",
                mime_type: "image/png",
                object_path: "a.png",
              },
              error: null,
            })),
          })),
        })),
      })),
      storage: {
        from: vi.fn(() => ({
          download: vi.fn(async () => ({
            data: new Blob(["ok"]),
            error: null,
          })),
        })),
      },
    } as never;
    const resolved = await resolveAssetImages([id], undefined, client);
    expect(resolved.resolved[0]).toBe("data:image/png;base64,b2s=");
    const missing = await resolveAssetImages([id], undefined, undefined);
    expect(missing.errors[0]?.error).toContain(
      "Local data client not available",
    );
  });
});

describe("skill import and marketplace services", () => {
  it("parses manifests and classifies import sources", () => {
    const manifest = parseSkillManifest(
      "---\nname: demo\ndescription: Demo\nauthor: Maker\nmetadata:\n  team: core\n---\n# Demo",
    );
    expect(manifest).toEqual({
      author: "Maker",
      description: "Demo",
      metadata: { team: "core" },
      name: "demo",
    });
    expect(() => parseSkillManifest("# missing")).toThrow(SkillImportError);
    expect(detectImportSource("https://github.com/a/b")).toBe("github");
    expect(
      detectImportSource("https://registry.npmjs.org/a/-/a-1.0.0.tgz"),
    ).toBe("npm-tarball");
    expect(detectImportSource("https://example.com/a.zip")).toBe("zip");
    expect(detectImportSource("not a url")).toBe("unknown");
  });

  it("imports a GitHub skill and rejects unsupported URLs", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              download_url: "https://raw.example/SKILL.md",
              name: "SKILL.md",
              path: "SKILL.md",
              size: 20,
              type: "file",
            },
            {
              download_url: null,
              name: "assets",
              path: "assets",
              size: 0,
              type: "dir",
            },
          ]),
        ),
      )
      .mockResolvedValueOnce(
        new Response("---\nname: demo\ndescription: Demo\n---\n# Demo"),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify([])));
    vi.stubGlobal("fetch", fetchMock);
    const imported = await importFromGitHub("https://github.com/owner/repo");
    expect(imported.manifest.name).toBe("demo");
    expect(imported.sourceUrl).toContain("github.com/owner/repo");
    await expect(
      importSkillFromUrl("https://example.com/skill.zip"),
    ).rejects.toMatchObject({ code: "unsupported_source" });
  });

  it("maps marketplace search and package detail responses", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            objects: [
              {
                package: {
                  author: { name: "Maker" },
                  description: "Demo",
                  keywords: ["agent-skill"],
                  links: { homepage: "https://example.com" },
                  name: "demo-skill",
                  version: "1.2.0",
                },
                score: { detail: { popularity: 0.5 } },
              },
            ],
            total: 1,
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            author: { name: "Maker" },
            description: "Demo",
            "dist-tags": { latest: "1.2.0" },
            homepage: "https://example.com",
            name: "demo-skill",
            readme: "# Demo",
            repository: "git+https://github.com/owner/repo.git",
            versions: {
              "1.0.0": {},
              "1.2.0": {
                dist: { tarball: "https://registry.example/demo.tgz" },
              },
            },
          }),
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const search = await searchMarketplace("demo", 0, 100);
    expect(search.skills[0]).toMatchObject({
      author: "Maker",
      downloads: 10000,
      packageName: "demo-skill",
    });
    const detail = await getMarketplaceDetail("demo-skill");
    expect(detail).toMatchObject({
      repository: "https://github.com/owner/repo",
      tarballUrl: "https://registry.example/demo.tgz",
      versions: ["1.0.0", "1.2.0"],
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("missing", { status: 404 })),
    );
    await expect(getMarketplaceDetail("missing")).rejects.toBeInstanceOf(
      MarketplaceError,
    );
  });
});

describe("job executor registry", () => {
  it("registers and retrieves executors by job type", () => {
    const executor = vi.fn(async () => ({ ok: true }));
    registerExecutor("image_generation", executor);
    expect(getExecutor("image_generation")).toBe(executor);
    expect(getExecutor("video_generation")).toBeUndefined();
  });
});
