import { realpathSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { createPersistSandboxFileTool } from "./persist-sandbox-file.js";

describe("persist sandbox file", () => {
  it("writes output to local storage and returns a local file URL", async () => {
    const sandbox = await mkdtemp(join(tmpdir(), "loomic-agent-sandbox-"));
    const storage = await mkdtemp(join(tmpdir(), "loomic-agent-storage-"));
    const filePath = join(sandbox, "output.png");
    const bytes = Buffer.from("generated image");
    await writeFile(filePath, bytes);
    const createUserClient = vi.fn(() => ({}) as never);

    try {
      const persist = createPersistSandboxFileTool({
        createUserClient,
        localStorageRoot: storage,
        localBaseUrl: "http://localhost:3001",
        sandboxDir: realpathSync(sandbox),
      });
      const output = await persist.invoke(
        { filePath, title: "Generated image" },
        { configurable: { access_token: "local-token" } },
      );
      const result = JSON.parse(output as string) as {
        path: string;
        url: string;
      };

      await expect(
        readFile(join(storage, "project-assets", result.path)),
      ).resolves.toEqual(bytes);
      expect(result.url).toBe(
        `http://localhost:3001/api/local-files/project-assets/${result.path}`,
      );
      expect(createUserClient).toHaveBeenCalledWith("local-token");
    } finally {
      await Promise.all([
        rm(sandbox, { recursive: true, force: true }),
        rm(storage, { recursive: true, force: true }),
      ]);
    }
  });
});
