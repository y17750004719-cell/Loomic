import { afterEach, describe, expect, it, vi } from "vitest";

import {
  SkillImportError,
  detectImportSource,
  importFromGitHub,
  importSkillFromUrl,
  parseSkillManifest,
} from "./skill-import-service.js";

afterEach(() => vi.unstubAllGlobals());

describe("skill import service", () => {
  it("parses valid manifests and reports malformed frontmatter", () => {
    expect(
      parseSkillManifest(
        `\n---\nname: demo\ndescription: A demo\nversion: "1.0"\nmetadata:\n  team: core\n---\n# Demo`,
      ),
    ).toMatchObject({ name: "demo", description: "A demo", version: "1.0" });
    for (const source of ["", "---\nname: demo", "---\n---\nbody"]) {
      expect(() => parseSkillManifest(source)).toThrow(SkillImportError);
    }
    expect(() =>
      parseSkillManifest("---\nname: demo\ndescription: [\n---"),
    ).toThrow(/YAML parse error/);
    expect(() => parseSkillManifest("---\nname: demo\n---\nbody")).toThrow(
      /description/,
    );
  });

  it("detects supported URL sources and rejects unsupported URLs", async () => {
    expect(detectImportSource("https://github.com/acme/skill")).toBe("github");
    expect(
      detectImportSource("https://registry.npmjs.org/acme/-/acme-1.0.0.tgz"),
    ).toBe("npm-tarball");
    expect(detectImportSource("https://example.com/skill.zip")).toBe("zip");
    expect(detectImportSource("not a URL")).toBe("unknown");
    await expect(
      importSkillFromUrl("https://example.com/skill.zip"),
    ).rejects.toMatchObject({
      code: "unsupported_source",
    });
  });

  it("imports a GitHub skill and collects text assets recursively", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              name: "SKILL.md",
              path: "SKILL.md",
              type: "file",
              download_url: "https://raw/skill",
              size: 10,
            },
            {
              name: "scripts",
              path: "scripts",
              type: "dir",
              download_url: null,
              size: 0,
            },
            {
              name: "assets",
              path: "assets",
              type: "dir",
              download_url: null,
              size: 0,
            },
          ]),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response("---\nname: demo\ndescription: Demo\n---\n# Demo", {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              name: "run.py",
              path: "scripts/run.py",
              type: "file",
              download_url: "https://raw/run",
              size: 2,
            },
            {
              name: "logo.png",
              path: "scripts/logo.png",
              type: "file",
              download_url: "https://raw/logo",
              size: 2,
            },
          ]),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response("print('ok')", { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              name: "notes.md",
              path: "assets/notes.md",
              type: "file",
              download_url: "https://raw/notes",
              size: 2,
            },
          ]),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response("notes", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await importFromGitHub(
      "https://github.com/acme/demo/tree/main",
    );
    expect(result.manifest.name).toBe("demo");
    expect(result.files).toEqual([
      {
        filePath: "scripts/run.py",
        content: "print('ok')",
        mimeType: "text/x-python",
      },
      {
        filePath: "assets/notes.md",
        content: "notes",
        mimeType: "text/markdown",
      },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it("maps GitHub failures to import errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("", {
            status: 404,
            statusText: "Not Found",
          }),
      ),
    );
    await expect(
      importFromGitHub("https://github.com/acme/missing"),
    ).rejects.toMatchObject({
      code: "github_fetch_error",
    });
  });
});
