import { afterEach, describe, expect, it, vi } from "vitest";

import { resolveAssetImages } from "../../../apps/server/src/agent/tools/resolve-asset-images.js";
import {
  getExecutor,
  registerExecutor,
} from "../../../apps/server/src/features/jobs/job-executor.js";
import {
  MarketplaceError,
  getMarketplaceDetail,
  searchMarketplace,
} from "../../../apps/server/src/features/skills/marketplace-service.js";
import {
  SkillImportError,
  detectImportSource,
  importFromGitHub,
  importSkillFromUrl,
  parseSkillManifest,
} from "../../../apps/server/src/features/skills/skill-import-service.js";

afterEach(() => vi.unstubAllGlobals());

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
