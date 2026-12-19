import { describe, expect, it } from "vitest";
import { isValidWorkflowConnection } from "../../../packages/shared/src/contracts.js";
import { classifyMjButton } from "../../../packages/shared/src/midjourney/buttons.js";
import { compileMidjourneyPrompt } from "../../../packages/shared/src/midjourney/compiler.js";
import {
  MIDJOURNEY_MODEL_ID,
  isMidjourneyModelId,
  midjourneyVersionOptions,
  parseMidjourneyModelId,
  toMidjourneyModelId,
} from "../../../packages/shared/src/midjourney/model-id.js";
import {
  mjButtonSchema,
  mjParamsSchema,
} from "../../../packages/shared/src/midjourney/schema.js";
import { MJ_VERSIONS } from "../../../packages/shared/src/midjourney/versions.js";
const compile = (patch: Record<string, unknown>, prompt = "a landscape") =>
  compileMidjourneyPrompt({
    prompt,
    params: mjParamsSchema.parse(patch),
    resolvedAssetUrls: { asset: "https://cdn.example/image.png" },
  });
describe("Midjourney authoritative compiler", () => {
  it("round trips the supported virtual model IDs without admitting unknown versions", () => {
    expect(isMidjourneyModelId(MIDJOURNEY_MODEL_ID)).toBe(true);
    expect(parseMidjourneyModelId(MIDJOURNEY_MODEL_ID)).toBeUndefined();
    for (const model of [
      "midjourney:v8.2",
      "midjourney:v8.1",
      "midjourney:v8",
      "midjourney:v7",
      "midjourney:v6",
      "midjourney:v6.1",
      "midjourney:v5.2",
      "midjourney:niji7",
      "midjourney:niji6",
      "midjourney:niji5",
      "midjourney:custom",
    ])
      expect(isMidjourneyModelId(model)).toBe(true);
    for (const option of midjourneyVersionOptions()) {
      expect(isMidjourneyModelId(option.id)).toBe(true);
      expect(parseMidjourneyModelId(option.id)).toBe(option.version);
      expect(toMidjourneyModelId(option.version)).toBe(option.id);
    }
    expect(parseMidjourneyModelId("midjourney:v4")).toBeUndefined();
    expect(isMidjourneyModelId("provider/midjourney:v7")).toBe(false);
  });
  it.each(Object.keys(MJ_VERSIONS))("compiles version %s", (version) => {
    const output = compile({ version });
    expect(output.compiledPrompt).toContain(
      MJ_VERSIONS[version as keyof typeof MJ_VERSIONS].flag,
    );
    expect(output.compiledPrompt).toContain(
      ["v8.2", "v8.1", "v8", "v7", "niji7"].includes(version)
        ? "--raw"
        : "--style raw",
    );
    expect(output.botType).toBe(
      version.startsWith("niji") ? "NIJI_JOURNEY" : "MID_JOURNEY",
    );
  });
  it("uses v7 as the shared default while v8.2 and v8.1 keep modern capabilities", () => {
    expect(mjParamsSchema.parse({}).version).toBe("v7");
    for (const version of ["v8.2", "v8.1"] as const) {
      expect(MJ_VERSIONS[version]).toMatchObject({
        flag: `--v ${version.slice(1)}`,
        modern: true,
        consistency: "oref",
        quality: ["0.5", "1", "2", "4"],
        iw: 3,
        sv: true,
      });
      expect(compile({ version, quality: "4" }).compiledPrompt).toContain(
        `--v ${version.slice(1)} --ar 1:1 --raw --q 4`,
      );
    }
  });
  it("compiles image weights, style references, modern and legacy consistency", () => {
    expect(
      compile({
        imageRefs: ["a"],
        iw: 3,
        srefItems: [{ kind: "asset", value: "asset", weight: 2 }],
        sw: 40,
        sv: 6,
        consistencyRefs: [{ kind: "asset", value: "asset" }],
        consistencyWeight: 600,
        exp: 30,
      }).compiledPrompt,
    ).toContain(
      "--sref https://cdn.example/image.png::2 --sw 40 --sv 6 --oref https://cdn.example/image.png --ow 600",
    );
    expect(
      compile({
        version: "v6.1",
        consistencyRefs: [{ kind: "asset", value: "asset" }],
        consistencyWeight: 40,
      }).compiledPrompt,
    ).toContain("--cref https://cdn.example/image.png --cw 40");
    expect(
      compile({ version: "custom", customVersion: "niji 9" }).botType,
    ).toBe("NIJI_JOURNEY");
  });
  it.each([
    { quality: "0.25" },
    { version: "v5.2", iw: 3 },
    { version: "v6.1", exp: 2 },
    { version: "v6.1", consistencyWeight: 101 },
    { version: "v5.2", sv: 6 },
    { version: "custom", customVersion: "7 --seed 1" },
  ])("rejects invalid version settings %j", (patch) =>
    expect(() => compile(patch)).toThrow(),
  );
  it.each(["a --seed 1", "a --quality 4", "a\n--v 7", "a\0x"])(
    "rejects prompt injection %s",
    (prompt) => expect(() => compile({}, prompt)).toThrow(),
  );
  it.each([
    "--seed 1",
    "--ar 2:1",
    "--draft\n--seed 1",
    "--draft https://bad.test",
    "--unknown 1",
    "--repeat 2",
  ])("rejects customArgs %s", (customArgs) =>
    expect(() => compile({ customArgs })).toThrow(),
  );
  it("rejects no/URL injection and compiles bounded custom args", () => {
    expect(() => compile({ no: "cat --seed 2" })).toThrow();
    expect(() =>
      compile({
        srefItems: [{ kind: "url", value: "http://127.0.0.1/secret" }],
      }),
    ).toThrow();
    expect(compile({ customArgs: "--draft" }).compiledPrompt).toContain(
      "--draft",
    );
  });
  it.each(["U1", "V2", "Vary Subtle", "Upscale Creative", "Reroll"])(
    "classifies supported %s",
    (label) =>
      expect(
        classifyMjButton({ label, customId: label, emoji: "" }).supported,
      ).toBe(true),
  );
  it.each(["Zoom Out", "Pan Left", "Vary Region"])("defers %s", (label) =>
    expect(
      classifyMjButton({ label, customId: label, emoji: "" }),
    ).toMatchObject({ supported: false, deferredPhase2: true }),
  );
  it("preserves U/V classification and rejects controls in profile parameters", () => {
    expect(
      classifyMjButton({
        label: "U1",
        customId: "MJ::JOB::upsample::1",
        emoji: "",
      }).single,
    ).toBe(true);
    expect(
      classifyMjButton({
        label: "V2",
        customId: "MJ::JOB::variation::2",
        emoji: "",
      }).remix,
    ).toBe(true);
    expect(() =>
      compile({ personalize: true, personalizeCode: "alpha\nbeta" }),
    ).toThrow("控制字符");
  });
  it("validates lineage, image limits, downstream video and cycles", () => {
    const nodes = [
      { id: "m", type: "midjourney-generator" },
      { id: "r", type: "midjourney-result" },
      { id: "v", type: "video-generator" },
      ...Array.from({ length: 6 }, (_, i) => ({
        id: String(i),
        type: "image-input",
      })),
    ];
    const edge = {
      source: "m",
      target: "r",
      sourceHandle: "image",
      targetHandle: "lineage",
    };
    expect(isValidWorkflowConnection(nodes, [], edge)).toBe(true);
    expect(
      isValidWorkflowConnection(nodes, [edge], { ...edge, source: "r" }),
    ).toBe(false);
    expect(
      isValidWorkflowConnection(nodes, [edge], {
        source: "r",
        target: "m",
        sourceHandle: "image",
        targetHandle: "image",
      }),
    ).toBe(false);
    expect(
      isValidWorkflowConnection(nodes, [], {
        source: "r",
        target: "v",
        sourceHandle: "image",
        targetHandle: "image",
      }),
    ).toBe(true);
    expect(
      isValidWorkflowConnection(
        nodes,
        Array.from({ length: 5 }, (_, i) => ({
          source: String(i),
          target: "m",
          sourceHandle: "image",
          targetHandle: "image",
        })),
        {
          source: "5",
          target: "m",
          sourceHandle: "image",
          targetHandle: "image",
        },
      ),
    ).toBe(false);
  });
});

describe("Midjourney button receipt normalization", () => {
  it("normalizes nullish optional values and rejects invalid types", async () => {
    expect(
      mjButtonSchema.parse({
        customId: "U1",
        emoji: null,
        label: null,
        style: null,
        type: null,
      }),
    ).toEqual({ customId: "U1", emoji: "", label: "" });
    expect(() =>
      mjButtonSchema.parse({ customId: "U1", style: "1" }),
    ).toThrow();
  });
});
