import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { discoverAddons } from "../scripts/generate-addons.mjs";

test("discovers added workspace add-ons and rejects missing surface exports", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "loomic-addons-"));
  const manifest = {
    name: "@loomic/addon-example",
    loomicAddon: true,
    exports: {
      "./server": "./server/index.ts",
      "./web": "./web/index.ts",
      "./manifest": "./addon.ts",
    },
  };
  try {
    await mkdir(path.join(root, "example"));
    await writeFile(
      path.join(root, "example/package.json"),
      JSON.stringify(manifest),
    );
    await writeFile(
      path.join(root, "example/addon.ts"),
      "export const manifest = {};",
    );
    assert.deepEqual(await discoverAddons(root), [manifest.name]);
    manifest.exports["./web"] = undefined;
    await writeFile(
      path.join(root, "example/package.json"),
      JSON.stringify(manifest),
    );
    await assert.rejects(() => discoverAddons(root), /Missing add-on exports/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
