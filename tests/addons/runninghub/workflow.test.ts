import assert from "node:assert/strict";
import { expect, it } from "vitest";
import { workflowNodeDescriptor } from "../../../addons/runninghub/addon.js";
import { inspectApp } from "../../../addons/runninghub/server/app-parameters.js";
import {
  exampleApp,
  h3imageRatioField,
  h3imageRatios,
} from "./acceptance/example-app.js";

import {
  inspectGraph,
  overrides,
} from "../../../addons/runninghub/server/client.js";
import { mapWorkflowFields } from "../../../addons/runninghub/web/workflow-draft.js";
import {
  DEFAULT_EXPAND_PROMPT,
  adjustableUpscaleFields,
  fieldSchema,
  initialUpscaleParams,
  mappedActionInputs,
  validateUpscaleParams,
  workflowId,
} from "../../../addons/runninghub/workflow.js";

it("retains compatible mappings and identifies fields that changed on refresh", () => {
  const clip = { class_type: "CLIPTextEncode" };
  const initial = inspectGraph(
    "123",
    JSON.stringify({
      "1": { ...clip, inputs: { text: "old default" } },
      "2": { ...clip, inputs: { text: "removed" } },
      "3": { ...clip, inputs: { text: "changed type" } },
    }),
  );
  const refreshed = inspectGraph(
    "123",
    JSON.stringify({
      "1": { ...clip, inputs: { text: "new default" } },
      "3": { ...clip, inputs: { text: 3 } },
      "4": { ...clip, inputs: { text: "new field" } },
    }),
  );
  const [one, two, three] = initial.fields;
  assert(one && two && three);
  const chosen = {
    ...one,
    label: "提示词",
    required: true,
    defaultValue: "mine",
  };
  const { fields, changes } = mapWorkflowFields(
    refreshed,
    [chosen, two, three],
    initial,
  );
  expect(fields).toEqual([chosen]);
  expect(changes).toEqual([
    expect.stringContaining("#1 提示词。请核对远端默认值"),
    expect.stringContaining("#2"),
    expect.stringContaining("#3"),
  ]);
});

it("resolves only imported media fields into workflow connection ports", () => {
  const fields = [
    {
      slotId: "image-slot",
      nodeId: "1",
      fieldName: "image",
      classType: "LoadImage",
      label: "Image",
      kind: "image" as const,
      required: true,
    },
    {
      slotId: "prompt-slot",
      nodeId: "2",
      fieldName: "text",
      classType: "TextEncode",
      label: "Prompt",
      kind: "text" as const,
      required: false,
    },
  ];
  expect(
    workflowNodeDescriptor.getPorts({
      type: workflowNodeDescriptor.type,
      data: { workflowFields: fields },
    }),
  ).toEqual([{ input: "image-slot", kind: "image", required: true }]);
  expect(
    workflowNodeDescriptor.getPorts({
      type: workflowNodeDescriptor.type,
      data: { workflowFields: "invalid" },
    }),
  ).toEqual([]);
});

it("keeps 19 digit IDs exact, excludes graph links and preserves slot identity across display changes", async () => {
  const id = "1980237776367083521";
  expect(
    workflowId(`https://www.runninghub.cn/workflow/${id}?source=workspace`),
  ).toBe(id);
  expect(workflowId(id)).toBe(id);
  expect(workflowId(`/run/workflow/${id}`)).toBe(id);
  expect(
    workflowId(`https://www.runninghub.ai/run/workflow/${id}/?from=copy`),
  ).toBe(id);
  expect(() => workflowId(`/run/ai-app/${id}`)).toThrow(
    "请使用「导入 AI 应用」",
  );
  expect(() =>
    workflowId(`https://www.runninghub.cn/run/ai-app/${id}`),
  ).toThrow("AI 应用");
  expect(() => workflowId(`https://example.test/run/workflow/${id}`)).toThrow();
  expect(() =>
    workflowId(`https://user@www.runninghub.cn/run/workflow/${id}`),
  ).toThrow();
  expect(() => workflowId(`https://example.test/workflow/${id}`)).toThrow();
  expect(() =>
    workflowId(`https://www.runninghub.cn/ai-detail/${id}`),
  ).toThrow();
  const graph = {
    "10": { class_type: "LoadImage", inputs: { image: "portrait.png" } },
    "20": { class_type: "LoadImage", inputs: { image: "background.png" } },
    "30": {
      class_type: "CLIPTextEncode",
      inputs: { text: "hello", clip: ["7", 0] },
    },
  };
  const a = inspectGraph(id, JSON.stringify(graph));
  expect(a.fields).toHaveLength(3);
  expect(
    inspectGraph(
      id,
      JSON.stringify({
        ...graph,
        "10": { ...graph["10"], _meta: { title: "改名" } },
      }),
    ).signature,
  ).toBe(a.signature);
  const asset = crypto.randomUUID();
  let uploads = 0;
  const [portrait, background] = a.fields;
  assert(background && portrait);
  const values = { [background.slotId]: asset, [portrait.slotId]: asset };
  const results = await overrides(a.fields, values, async () => {
    uploads++;
    return { fileName: "saved", download_url: "https://cdn.example/test" };
  });
  expect(uploads).toBe(1);
  expect(results.map((v) => [v.nodeId, v.fieldValue])).toEqual([
    ["10", "saved"],
    ["20", "saved"],
    ["30", "hello"],
  ]);
});

it("uses slot upload modes and preserves numeric and boolean overrides", async () => {
  const graph = inspectGraph(
    "123",
    JSON.stringify({
      "1": { class_type: "LoadImage", inputs: { image: "a.png" } },
      "2": { class_type: "URLLoader", inputs: { url: "" } },
      "3": { class_type: "Sampler", inputs: { seed: 123, active: true } },
    }),
  );
  const [portrait, bg, seed, active] = graph.fields;
  assert(portrait && bg && seed && active);
  const p = crypto.randomUUID();
  const b = crypto.randomUUID();
  const upload = async (id: string) => ({
    fileName: `${id}.png`,
    download_url: `https://cdn.example/${id}`,
  });
  const list = await overrides(
    [portrait, { ...bg, kind: "image-url", defaultValue: undefined }],
    { [bg.slotId]: b, [portrait.slotId]: p },
    upload,
  );
  expect(list.map((f) => f.fieldValue)).toEqual([
    `${p}.png`,
    `https://cdn.example/${b}`,
  ]);
  const scalars = await overrides(
    [seed, active],
    { [seed.slotId]: 987, [active.slotId]: false },
    upload,
  );
  expect(scalars.map((f) => [f.fieldName, f.fieldValue])).toEqual([
    ["seed", 987],
    ["active", false],
  ]);
  await expect(
    overrides([seed], { [seed.slotId]: true }, upload),
  ).rejects.toThrow("类型不匹配");
});

it("summarizes only valid unique links and keeps raw input values out of graph data", () => {
  const { nodes, edges, fields } = inspectGraph(
    "123",
    JSON.stringify({
      "1": { class_type: "CLIPTextEncode", inputs: { text: "first" } },
      "2": { class_type: "CLIPTextEncode", inputs: { text: "second" } },
      "3": {
        class_type: "KSampler",
        inputs: {
          a: ["1", 0],
          duplicate: ["1", 1],
          badSlot: ["2", -1],
          missing: ["9", 0],
          wrongShape: ["2", 0, 1],
          path: "private/model.bin",
        },
      },
    }),
  );
  expect(nodes.map((node) => node.id)).toEqual(["1", "2", "3"]);
  expect(edges).toEqual([{ source: "1", target: "3" }]);
  expect(JSON.stringify({ nodes, edges })).not.toContain("private/model.bin");
  expect(
    fields
      .filter((field) => field.fieldName === "text")
      .map((field) => field.nodeId),
  ).toEqual(["1", "2"]);
});

it("retains candidate fields when graph display limits are exceeded", () => {
  const nodes = Object.fromEntries(
    Array.from({ length: 401 }, (_, i) => [
      String(i),
      { class_type: "Prompt", inputs: { text: "example" } },
    ]),
  );
  const preview = inspectGraph("123", JSON.stringify(nodes));
  expect(preview).toMatchObject({
    nodes: [],
    edges: [],
    graphUnavailable: "too-large",
  });
  expect(preview.fields).toHaveLength(401);
  const dense = Object.fromEntries(
    Array.from({ length: 42 }, (_, i) => [
      String(i),
      {
        class_type: "Prompt",
        inputs: Object.fromEntries(
          Array.from({ length: i }, (_, j) => [String(j), [String(j), 0]]),
        ),
      },
    ]),
  );
  expect(inspectGraph("123", JSON.stringify(dense))).toMatchObject({
    nodes: [],
    edges: [],
    graphUnavailable: "too-large",
  });
});

it("parses exact application IDs and rejects untrusted or mismatched links", () => {
  const id = "1937084629516193794";
  expect(workflowId(id, "app")).toBe(id);
  expect(
    workflowId(`https://www.runninghub.cn/ai-detail/${id}?from=copy`, "app"),
  ).toBe(id);
  expect(workflowId(`/run/ai-app/${id}`, "app")).toBe(id);
  expect(workflowId(`https://www.runninghub.ai/run/ai-app/${id}/`, "app")).toBe(
    id,
  );
  expect(() =>
    workflowId(`https://example.test/ai-detail/${id}`, "app"),
  ).toThrow();
  expect(() =>
    workflowId(`https://www.runninghub.cn/workflow/${id}`, "app"),
  ).toThrow("请使用「导入 AI 工作流」");
  expect(() => workflowId(`/run/workflow/${id}`, "app")).toThrow(
    "请使用「导入 AI 工作流」",
  );
});

it("imports the RunningHub API documentation URL as an AI app", () => {
  const id = "2051722999090434050";
  const path = `/call-api/api-detail/${id}`;
  expect(workflowId(path, "app")).toBe(id);
  const relative = `${path}?apiType=4&from=copy`;
  for (const link of [relative, `https://www.runninghub.cn${relative}`]) {
    expect(workflowId(link, "app")).toBe(id);
    expect(() => workflowId(link, "workflow")).toThrow(
      "这是 AI 应用链接，请使用「导入 AI 应用」。",
    );
  }
  expect(() => workflowId(`https://example.test${path}`, "app")).toThrow();
});

it("updates application fields and defaults by signature while ignoring display-only changes", () => {
  const inspect = (input: unknown) => inspectApp("1937084629516193794", input);
  const initial = inspect(exampleApp);
  const updated = structuredClone(exampleApp);
  updated.statisticsInfo.useCount = "999";
  updated.nodeInfoList.reverse();
  const model = updated.nodeInfoList.find((f) => f.fieldName === "model");
  assert(model);
  model.description = "New display label";
  expect(inspect(updated).signature).toBe(initial.signature);
  const steps = updated.nodeInfoList.find((f) => f.fieldName === "steps");
  assert(steps);
  steps.fieldData = '["INT",{"min":2,"max":8,"step":2}]';
  expect(inspect(updated).signature).not.toBe(initial.signature);
  model.fieldData = '[{"name":"Displayed Pro","index":"pro"}]';
  const edited = initial.fields.map((f) =>
    f.fieldName === "model"
      ? { ...f, label: "My model", defaultValue: "max" }
      : f,
  );
  const mapped = mapWorkflowFields(inspect(updated), edited, initial);
  expect(mapped.fields.find((f) => f.fieldName === "model")).toMatchObject({
    label: "My model",
    defaultValue: "pro",
    options: [{ label: "Displayed Pro", value: "pro" }],
  });
  expect(mapped.changes).toContain(
    "New display label的默认值已失效，已恢复远端默认值。",
  );
  updated.nodeInfoList.push({
    nodeId: "60",
    fieldName: "audio",
    fieldType: "AUDIO",
    description: "Audio",
  });
  expect(inspect(updated).unsupportedFields).toEqual([
    expect.stringContaining("audio"),
  ]);
});

it("imports H3image COMBO ratios and preserves legacy LIST defaults", () => {
  const inspect = (field: unknown) =>
    inspectApp("2123475099692134402", {
      webappName: "H3image",
      nodeInfoList: [field],
    });
  const preview = inspect(h3imageRatioField);
  expect(preview.unsupportedFields).toEqual([]);
  expect(preview.fields).toMatchObject([
    {
      fieldName: "aspect_ratio",
      kind: "select",
      defaultValue: h3imageRatios[5],
      options: h3imageRatios.map((value) => ({ value, label: value })),
    },
  ]);
  expect(
    inspect({ ...h3imageRatioField, fieldValue: null }).fields[0],
  ).toMatchObject({ defaultValue: h3imageRatios[0] });
  expect(
    inspect({
      ...h3imageRatioField,
      fieldValue: undefined,
      fieldData: [{ name: "Wide", index: 2 }, { default: 2 }],
    }).fields[0],
  ).toMatchObject({
    defaultValue: "2",
    options: [{ value: "2", label: "Wide" }],
  });
  expect(
    inspect({
      ...h3imageRatioField,
      fieldValue: undefined,
      fieldData: [
        { name: "Legacy label", description: "New label", index: 2 },
        { name: "  Narrow  ", description: "", index: 1 },
        { description: "  Fallback  ", index: 0 },
      ],
    }).fields[0],
  ).toMatchObject({
    options: [
      { value: "2", label: "Legacy label" },
      { value: "1", label: "Narrow" },
      { value: "0", label: "Fallback" },
    ],
  });
});

it("imports RunningHub SWITCH fields using descriptions and fastIndex order", () => {
  const items = [
    {
      name: "value6",
      index: 6,
      description: "8k像素",
      fastIndex: 1,
      descriptionEn: "8k pixels",
    },
    { name: "value2", index: 2, description: "2k像素 ", fastIndex: 2 },
    { name: " value1 ", index: 1, description: "", fastIndex: 2 },
    { name: " ", index: "0", description: "", fastIndex: null },
  ];
  const inspect = (fieldValue: string, choices = items) =>
    inspectApp("2051722999090434050", {
      webappName: "SeedVR2.5 图片快速高清放大",
      nodeInfoList: [
        {
          nodeId: "1",
          fieldName: "easy anythingIndexSwitch",
          fieldType: "SWITCH",
          fieldValue,
          description: "像素选择",
          fieldData: JSON.stringify(choices),
        },
      ],
    });
  const preview = inspect("2");

  expect(preview.unsupportedFields).toEqual([]);
  expect(preview.fields).toMatchObject([
    {
      fieldName: "easy anythingIndexSwitch",
      kind: "select",
      defaultValue: "2",
      options: [
        { value: "0", label: "0" },
        { value: "6", label: "8k像素" },
        { value: "2", label: "2k像素" },
        { value: "1", label: "value1" },
      ],
    },
  ]);
  expect(inspect("0").fields[0]?.defaultValue).toBe("0");
  expect(inspect("42").unsupportedFields).toHaveLength(1);
  expect(
    inspect("2", [...items, ...items.slice(0, 1)]).unsupportedFields,
  ).toHaveLength(1);
});

it.each([
  { options: [] },
  { options: [""] },
  { options: [2] },
  { options: ["a", "a"] },
  { options: Array.from({ length: 257 }, (_, i) => String(i)) },
  { options: ["a"], default: "b" },
  { options: ["a"], multiselect: true },
])("rejects invalid COMBO settings %#", (settings) => {
  const preview = inspectApp("2123475099692134402", {
    webappName: "H3image",
    nodeInfoList: [
      {
        ...h3imageRatioField,
        fieldValue: undefined,
        fieldData: ["COMBO", settings],
      },
    ],
  });
  expect(preview.fields).toEqual([]);
  expect(preview.unsupportedFields).toEqual([
    expect.stringContaining("aspect_ratio"),
  ]);
});

it.each(["workflow", "app"] as const)(
  "maps %s expand inputs without a client mask and fills the optional prompt",
  (variant) => {
    const fields = fieldSchema.array().parse([
      {
        slotId: "original",
        nodeId: "1",
        fieldName: "image",
        classType: "LoadImage",
        kind: "image",
        label: "原图",
        required: true,
      },
      {
        slotId: "mask",
        nodeId: "2",
        fieldName: "image",
        classType: "LoadImageMask",
        kind: "image",
        label: "蒙版",
        required: true,
      },
      {
        slotId: "prompt",
        nodeId: "3",
        fieldName: "text",
        classType: "CLIPTextEncode",
        kind: "text",
        label: "提示词",
        required: true,
      },
    ]);
    const id = "00000000-0000-4000-8000-000000000001";
    const definition = {
      id,
      name: "Outpaint",
      workflowId: "123",
      sourceType: variant,
      revision: 1,
      archived: false,
      signature: "test",
      fields,
    };
    const source = {
      type: "runninghub",
      variant,
      definitionId: id,
      revision: 1,
      map: { image: "original", mask: "mask", prompt: "prompt" },
    };
    expect(
      mappedActionInputs("expand", source, definition, id, undefined, "  "),
    ).toEqual({ original: id, prompt: DEFAULT_EXPAND_PROMPT });
    expect(
      mappedActionInputs("expand", source, definition, id, undefined, " 水面 "),
    ).toEqual({ original: id, prompt: "水面" });
    expect(
      mappedActionInputs(
        "expand",
        { ...source, map: { image: "original", mask: "mask" } },
        { ...definition, fields: fields.slice(0, 2) },
        id,
      ),
    ).toEqual({ original: id });
    for (const slot of ["original", "prompt", "unknown"]) {
      expect(() =>
        mappedActionInputs(
          "expand",
          { ...source, map: { ...source.map, mask: slot } },
          definition,
          id,
        ),
      ).toThrow("独立的蒙版");
    }
  },
);

it.each(["workflow", "app"] as const)(
  "maps single-image %s upscale bindings",
  (variant) => {
    const id = "00000000-0000-4000-8000-000000000001";
    const fields = fieldSchema.array().parse([
      {
        slotId: "original",
        nodeId: "1",
        fieldName: "image",
        classType: "LoadImage",
        kind: "image",
        label: "原图",
        required: true,
      },
      {
        slotId: "scale",
        nodeId: "2",
        fieldName: "scale",
        classType: "Upscale",
        kind: "number",
        label: "倍率",
        required: true,
      },
    ]);
    const definition = {
      id,
      name: "Upscale",
      workflowId: "123",
      sourceType: variant,
      revision: 1,
      archived: false,
      signature: "test",
      fields,
    };
    const source = {
      type: "runninghub",
      variant,
      definitionId: id,
      revision: 1,
      map: { image: "original", params: { scale: 4 } },
    };
    expect(mappedActionInputs("upscale", source, definition, id)).toEqual({
      original: id,
      scale: 4,
    });
    expect(
      mappedActionInputs(
        "upscale",
        source,
        definition,
        id,
        undefined,
        undefined,
        { scale: 2 },
      ),
    ).toEqual({ original: id, scale: 2 });
    expect(adjustableUpscaleFields(definition, source)).toMatchObject([
      { slotId: "scale", kind: "number" },
    ]);
    expect(initialUpscaleParams(definition, source)).toEqual({ scale: 4 });
    expect(
      validateUpscaleParams(definition, source, { scale: 2 }),
    ).toBeUndefined();
    expect(source.map.params).toEqual({ scale: 4 });
    expect(() =>
      mappedActionInputs(
        "upscale",
        source,
        definition,
        id,
        undefined,
        undefined,
        { original: id },
      ),
    ).toThrow();
    expect(() =>
      mappedActionInputs("upscale", source, { ...definition, revision: 2 }, id),
    ).toThrow();
    expect(() =>
      mappedActionInputs(
        "upscale",
        { ...source, map: { image: "scale" } },
        definition,
        id,
      ),
    ).toThrow();
  },
);
