import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";

import { FileDatabase, tableRows } from "../src/database/legacy-file-store.js";
import {
  readLocalAsset,
  writeLocalAsset,
} from "../src/features/uploads/upload-service.js";
import { extractCanvasImages } from "./extract-canvas-images.js";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const roots: string[] = [];
afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

async function fixture(buffer = PNG) {
  const dataRoot = await mkdtemp(join(tmpdir(), "loomic-extract-images-"));
  roots.push(dataRoot);
  const options = { dataRoot, localStorageRoot: join(dataRoot, "storage") };
  const file = {
    id: "image-1",
    dataURL: `data:image/png;base64,${buffer.toString("base64")}`,
    mimeType: "image/png",
    created: 123,
  };
  const canvas = {
    id: "canvas-1",
    project_id: "project-1",
    version: 7,
    content: {
      elements: [{ type: "image", fileId: "image-1" }],
      files: { "image-1": file },
      custom: "keep",
    },
  };
  const original = JSON.stringify({ canvases: [canvas] }, null, 2);
  await writeFile(join(dataRoot, "canvases.json"), original);
  await writeFile(
    join(dataRoot, "projects.json"),
    JSON.stringify({
      projects: [{ id: "project-1", workspace_id: "workspace-2" }],
    }),
  );
  return { ...options, original };
}

it("backs up exact data, preserves metadata, uses the project's workspace, and is idempotent", async () => {
  const options = await fixture();
  const result = await extractCanvasImages(options);
  expect(result.extracted).toBe(1);
  expect(await readFile(result.backupPath as string, "utf8")).toBe(
    options.original,
  );
  const saved = JSON.parse(
    await readFile(join(options.dataRoot, "canvases.json"), "utf8"),
  );
  const canvas = saved.canvases[0];
  expect(canvas.version).toBe(8);
  expect(canvas.content).toMatchObject({
    elements: [{ type: "image", fileId: "image-1" }],
    custom: "keep",
  });
  const file = canvas.content.files["image-1"];
  expect(file).toMatchObject({
    id: "image-1",
    mimeType: "image/png",
    created: 123,
  });
  expect(file.dataURL).toMatch(
    /^oss:\/\/project-assets\/workspace-2\/canvas-files\/canvas-1\/image-1-/,
  );
  const objectPath = file.dataURL.slice("oss://project-assets/".length);
  expect(
    await readLocalAsset(
      options.localStorageRoot,
      "project-assets",
      objectPath,
    ),
  ).toSatisfy((stored: Buffer) => stored.equals(PNG));
  const migrated = await readFile(
    join(options.dataRoot, "canvases.json"),
    "utf8",
  );
  expect(await extractCanvasImages(options)).toMatchObject({
    extracted: 0,
    backupPath: undefined,
  });
  expect(await readFile(join(options.dataRoot, "canvases.json"), "utf8")).toBe(
    migrated,
  );
  expect(
    (await readdir(options.dataRoot)).filter((name) =>
      name.startsWith("canvases.backup-"),
    ),
  ).toHaveLength(1);
});

it("also extracts recovery metadata and preserves existing URL references", async () => {
  const options = await fixture();
  await new FileDatabase(options.dataRoot).transaction(
    (state) => {
      const canvas = tableRows(state, "canvases")[0];
      if (!canvas) throw new Error("Missing fixture");
      canvas.recovered_files = {
        recovered: {
          id: "recovered",
          dataURL: `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString("base64")}`,
        },
        existing: { dataURL: "https://example.test/image.png" },
      };
    },
    ["canvases"],
  );
  expect((await extractCanvasImages(options)).extracted).toBe(2);
  const { canvases } = JSON.parse(
    await readFile(join(options.dataRoot, "canvases.json"), "utf8"),
  );
  expect(canvases[0].recovered_files.recovered.dataURL).toMatch(
    /^oss:\/\/.*\.svg$/,
  );
  expect(canvases[0].recovered_files.existing.dataURL).toBe(
    "https://example.test/image.png",
  );
});

it.each([
  "data:image/png;base64,%%%",
  "data:image/png;base64,aGVsbG8=",
  "data:image/png,broken",
])("leaves the database untouched on invalid image %s", async (dataURL) => {
  const options = await fixture();
  const source = JSON.parse(options.original);
  source.canvases[0].content.files["bad-image"] = { dataURL };
  const original = JSON.stringify(source);
  await writeFile(join(options.dataRoot, "canvases.json"), original);
  await expect(extractCanvasImages(options)).rejects.toThrow();
  expect(await readFile(join(options.dataRoot, "canvases.json"), "utf8")).toBe(
    original,
  );
  expect(
    await readdir(
      join(
        options.localStorageRoot,
        "project-assets/workspace-2/canvas-files/canvas-1",
      ),
    ),
  ).toEqual([]);
});

it("refuses to overwrite a different existing file", async () => {
  const options = await fixture();
  const hash = createHash("sha256").update(PNG).digest("hex");
  const objectPath = `workspace-2/canvas-files/canvas-1/image-1-${hash}.png`;
  await writeLocalAsset(
    options.localStorageRoot,
    "project-assets",
    objectPath,
    Buffer.from("corrupt"),
  );
  await expect(extractCanvasImages(options)).rejects.toThrow(
    "Stored image differs",
  );
  expect(await readFile(join(options.dataRoot, "canvases.json"), "utf8")).toBe(
    options.original,
  );
  expect(
    (
      await readLocalAsset(
        options.localStorageRoot,
        "project-assets",
        objectPath,
      )
    ).toString(),
  ).toBe("corrupt");
});

it("migrates legacy images larger than the current upload limit without changing bytes", async () => {
  const buffer = Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)]);
  const options = await fixture(buffer);
  const result = await extractCanvasImages(options);
  expect(result.imageBytes).toBe(buffer.length);
  expect(result.newBytes).toBeLessThan(1024 * 1024);
  const saved = JSON.parse(
    await readFile(join(options.dataRoot, "canvases.json"), "utf8"),
  );
  const objectPath = saved.canvases[0].content.files["image-1"].dataURL.slice(
    "oss://project-assets/".length,
  );
  expect(
    await readLocalAsset(
      options.localStorageRoot,
      "project-assets",
      objectPath,
    ),
  ).toSatisfy((stored: Buffer) => stored.equals(buffer));
});
