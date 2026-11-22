import type { Definition, Field } from "@loomic/addon-runninghub/workflow";
import type { WorkflowActionSource } from "@loomic/shared";
import { expect, it } from "vitest";
import {
  actionBindingError,
  mappedActionInputs,
} from "@/components/workflow/utils/image-action";

const field = (slotId: string, kind: Field["kind"]): Field => ({
  slotId,
  label: slotId,
  nodeId: slotId,
  fieldName: slotId,
  classType: "Fixture",
  kind,
  required: true,
});
const definition: Definition = {
  id: "688a9210-ccbd-44c8-a17d-7ab69bbafa50",
  connectionId: "runninghub",
  workflowId: "12",
  revision: 1,
  archived: false,
  name: "Fixture",
  signature: "fixture",
  fields: [
    field("original", "image"),
    field("brush", "image"),
    field("prompt", "text"),
  ],
};
const binding: WorkflowActionSource = {
  type: "runninghub",
  definitionId: definition.id,
  revision: 1,
  map: {
    image: "original",
    mask: "brush",
    maskFormat: "white-brush",
    params: { prompt: "erase" },
  },
};

it("maps only the configured media slots and validates required parameters", () => {
  const image = "688a9210-ccbd-44c8-a17d-7ab69bbafa51";
  const mask = "688a9210-ccbd-44c8-a17d-7ab69bbafa52";
  expect(mappedActionInputs("erase", binding, definition, image, mask)).toEqual(
    { original: image, brush: mask, prompt: "erase" },
  );
  expect(() =>
    mappedActionInputs(
      "erase",
      { ...binding, map: { ...binding.map, mask: "original" } },
      definition,
      image,
      mask,
    ),
  ).toThrow("蒙版");
  expect(() =>
    mappedActionInputs(
      "erase",
      { ...binding, map: { ...binding.map, params: {} } },
      definition,
      image,
      mask,
    ),
  ).toThrow("prompt");
  expect(
    mappedActionInputs(
      "cutout",
      binding,
      { ...definition, fields: [definition.fields[0]!, definition.fields[2]!] },
      image,
      mask,
    ),
  ).toEqual({ original: image, prompt: "erase" });
});

it("rejects archived, superseded and incompatible field bindings", () => {
  expect(actionBindingError("erase", binding, [definition])).toBe("");
  expect(
    actionBindingError("erase", binding, [{ ...definition, archived: true }]),
  ).toContain("失效");
  expect(
    actionBindingError("erase", binding, [{ ...definition, revision: 2 }]),
  ).toContain("失效");
  expect(
    actionBindingError("erase", binding, [
      {
        ...definition,
        fields: [field("original", "text"), ...definition.fields.slice(1)],
      },
    ]),
  ).toContain("原图字段");
});
