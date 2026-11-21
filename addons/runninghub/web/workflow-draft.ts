import { type Field, type Preview, isMedia } from "../workflow.js";

export function mapWorkflowFields(
  preview: Preview,
  previous: Field[],
  source?: Pick<Preview, "fields" | "signature">,
) {
  const fields: Field[] = [];
  const changes: string[] = [];
  const bySlot = new Map(preview.fields.map((field) => [field.slotId, field]));
  const previousBySlot = new Map(
    source?.fields.map((field) => [field.slotId, field]),
  );
  for (const field of previous) {
    const now = bySlot.get(field.slotId);
    if (
      !now ||
      now.classType !== field.classType ||
      now.nodeId !== field.nodeId ||
      now.fieldName !== field.fieldName ||
      (!(isMedia(field) && (now.kind === "image" || now.kind === "text")) &&
        now.kind !== field.kind)
    ) {
      changes.push(
        `#${field.nodeId} ${field.label}。字段已移除或类型已变，请重新选择。`,
      );
      continue;
    }
    fields.push(field);
    const former = previousBySlot.get(field.slotId);
    if (
      source?.signature !== preview.signature &&
      former &&
      !isMedia(field) &&
      former.defaultValue !== now.defaultValue
    )
      changes.push(
        `#${field.nodeId} ${field.label}。请核对远端默认值，已保留你的设置。`,
      );
  }
  if (source && source.signature !== preview.signature && !changes.length)
    changes.push("远端工作流已更新。请核对节点、连线和字段后再保存。");
  return { fields, changes };
}
