import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { expect, it } from "vitest";
import type { RecordData } from "../../database/file-store.js";
import { externalizeMedia } from "./inline-media.js";

it("repairs only legacy MIME declarations, preserves bytes and rejects mismatches on live writes", async () => {
  const root = await mkdtemp(join(tmpdir(), "loomic-legacy-mime-"));
  try {
    const jpeg = await sharp({
      create: { width: 2, height: 2, channels: 3, background: "red" },
    })
      .jpeg()
      .toBuffer();
    const image = `data:image/png;base64,${jpeg.toString("base64")}`;
    const assets: RecordData[] = [];
    await expect(
      externalizeMedia(image, root, assets, "workspace"),
    ).rejects.toThrow(/mismatch/);
    expect(assets).toEqual([]);
    const repaired = await externalizeMedia(
      { items: [JSON.stringify({ image })] },
      root,
      assets,
      "workspace",
      "http://localhost:3001",
      true,
    );
    expect(JSON.stringify(repaired)).not.toContain("base64");
    expect(assets).toHaveLength(1);
    expect(assets[0]?.mime_type).toBe("image/jpeg");
    expect(assets[0]?.object_path).toMatch(/\.jpg$/);
    expect(
      await readFile(
        join(root, "project-assets", String(assets[0]?.object_path)),
      ),
    ).toEqual(jpeg);
    await expect(
      externalizeMedia(image, root, assets, "workspace"),
    ).rejects.toThrow(/mismatch/);
    const bmp = Buffer.alloc(64);
    bmp.write("BM");
    await expect(
      externalizeMedia(
        `data:image/png;base64,${bmp.toString("base64")}`,
        root,
        [],
        "workspace",
        undefined,
        true,
      ),
    ).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
