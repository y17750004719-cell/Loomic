import { requestWorkflow } from "@loomic/addon-runninghub/api";
import {
  type Definition,
  type ImageAction,
  mappedActionInputs,
} from "@loomic/addon-runninghub/workflow";
import type { WorkflowActionSource } from "@loomic/shared";

export { type ImageAction, mappedActionInputs };
export const actionLabels = { cutout: "抠图", erase: "擦除" };
export const readDefinitions = async (token: string) =>
  (await requestWorkflow<{ definitions: Definition[] }>(token, "definitions"))
    .definitions;

export function actionBindingError(
  action: ImageAction,
  source: WorkflowActionSource | undefined,
  definitions: Definition[],
) {
  const placeholder = "00000000-0000-4000-8000-000000000001";
  try {
    mappedActionInputs(
      action,
      source,
      definitions.find(
        (item) =>
          source?.type === "runninghub" && item.id === source.definitionId,
      ),
      placeholder,
      placeholder,
    );
    return "";
  } catch (error) {
    return error instanceof Error ? error.message : "图片工具配置无效。";
  }
}
