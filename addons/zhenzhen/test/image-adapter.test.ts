import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import type { ImageGenerateParams } from "../image-types.js";
import { ZhenzhenImageProvider } from "../server/image-adapter.js";

describe("ZHENZHEN region editing", () => {
  it.each<[string, Partial<ImageGenerateParams>, string]>([
    ["zhenzhen-image-nb-2.1", {}, "unsupported_option"],
    ["zhenzhen-image-g-v2.6-lowprice", {}, "unsupported_option"],
    ["zhenzhen-image-g-v2.5-flare", {}, "unsupported_option"],
    [
      "zhenzhen-image-g-v2.6-flare",
      { outputFormat: "gif" },
      "unsupported_format",
    ],
    [
      "zhenzhen-image-g-v2.6-flare",
      { outputFormat: "svg" },
      "unsupported_format",
    ],
    ["zhenzhen-image-g-v2.6-flare", { inputImages: [] }, "invalid_input"],
  ])(
    "rejects invalid edit mask requests for %s with %j",
    async (
      model,
      { inputImages = ["https://fixture.test/original.png"], ...options },
      code,
    ) => {
      const fetchFixture = vi.fn<typeof fetch>();
      const provider = new ZhenzhenImageProvider("fixture", {
        name: "ZHENZHEN/z-image",
        models: [],
        fetch: fetchFixture,
      });
      const params = {
        model,
        prompt: "Edit",
        ...(inputImages.length ? { inputImages } : {}),
        editMask: Buffer.from("mask"),
        ...options,
      };
      const error = {
        code,
        ...(options.outputFormat
          ? { message: "ZHENZHEN mask editing requires static images." }
          : {}),
      };
      expect(() => provider.validateParams(params)).toThrowError(
        expect.objectContaining(error),
      );
      await expect(provider.createPrediction(params)).rejects.toMatchObject(
        error,
      );
      expect(fetchFixture).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["zhenzhen-image-nb-2.1", "4k"],
    ["zhenzhen-image-nb-flash", "1k"],
  ])(
    "uploads the original and marked images for %s",
    async (model, resolution) => {
      const uploaded: string[] = [];
      const fetchFixture = vi
        .fn<typeof fetch>()
        .mockImplementation(async (url, init) => {
          const path = new URL(String(url)).pathname;
          if (path.endsWith("/files/upload")) {
            const file = (init?.body as FormData).get("file");
            if (!(file instanceof Blob))
              throw new Error("Missing image upload");
            const label = await file.text();
            uploaded.push(label);
            return Response.json({ url: `https://fixture.test/${label}.png` });
          }
          expect(path).toMatch(/\/image\/generations$/);
          expect(JSON.parse(String(init?.body))).toEqual({
            model,
            prompt: "Expand",
            n: 1,
            images: [
              "https://fixture.test/original.png",
              "https://fixture.test/marked.png",
            ],
            size: "16:9",
            metadata: { resolution },
          });
          return Response.json({ task_id: "expand-task" });
        });
      const id = `ZHENZHEN/z-image:${model}`;
      const provider = new ZhenzhenImageProvider("fixture", {
        name: "ZHENZHEN/z-image",
        models: [{ id, model, displayName: model, description: "" }],
        fetch: fetchFixture,
      });
      await expect(
        provider.createPrediction({
          model: id,
          prompt: "Expand",
          inputImages: [
            "data:image/png;base64,b3JpZ2luYWw=",
            "data:image/png;base64,bWFya2Vk",
          ],
          aspectRatio: "16:9",
          resolution,
        }),
      ).resolves.toEqual({ id: "expand-task", status: "starting" });
      expect(uploaded.toSorted()).toEqual(["marked", "original"]);
      expect(fetchFixture).toHaveBeenCalledTimes(3);
    },
  );

  it.each([
    ["flare", 2, 1, "32x16"],
    ["sunburst", 2, 1, "32x16"],
    ["flare", 4096, 8, "auto"],
  ])(
    "uses a transparent PNG mask for GPT Image 2.6 %s at %i×%i (size %s)",
    async (variant, width, height, size) => {
      const selection = Buffer.alloc(width * height);
      selection[1] = 1;
      const model = `zhenzhen-image-g-v2.6-${variant}`;
      const fetchFixture = vi
        .fn<typeof fetch>()
        .mockImplementation(async (url, init) => {
          if (String(url).endsWith("/files/upload")) {
            const file = (init?.body as FormData).get("file");
            if (!(file instanceof Blob)) throw new Error("Missing mask upload");
            expect(file.type).toBe("image/png");
            const { data, info } = await sharp(
              Buffer.from(await file.arrayBuffer()),
            )
              .raw()
              .toBuffer({ resolveWithObject: true });
            expect(info).toMatchObject({ width, height, channels: 4 });
            expect([...data.subarray(0, 8)]).toEqual([
              255, 255, 255, 255, 255, 255, 255, 0,
            ]);
            return Response.json({ url: "https://fixture.test/mask.png" });
          }
          expect(JSON.parse(String(init?.body))).toMatchObject({
            images: ["https://fixture.test/original.png"],
            mask_url: "https://fixture.test/mask.png",
            output_format: "png",
            size,
          });
          return Response.json({ task_id: "mask-task" });
        });
      const provider = new ZhenzhenImageProvider("fixture", {
        name: "ZHENZHEN/z-image",
        models: [],
        fetch: fetchFixture,
      });
      const pixels = Buffer.alloc(width * height * 4, 255);
      pixels[7] = 0;
      const editMask = await sharp(pixels, {
        raw: { width, height, channels: 4 },
      })
        .png()
        .toBuffer();
      const validate = vi.spyOn(provider, "validateParams");
      const params: ImageGenerateParams = {
        model,
        prompt: "Erase",
        inputImages: ["https://fixture.test/original.png"],
        ...(size === "auto" ? { resolution: "auto" } : { size }),
        editMask,
      };
      await expect(provider.createPrediction(params)).resolves.toEqual({
        id: "mask-task",
        status: "starting",
      });
      expect(validate).toHaveBeenCalledExactlyOnceWith(params);
      expect(params).not.toHaveProperty("outputFormat");
      expect(fetchFixture).toHaveBeenCalledTimes(2);
    },
  );
});
