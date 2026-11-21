import {
  type Field,
  type Preview,
  isMedia,
  validateFieldValue,
} from "../workflow.js";

export function mapWorkflowFields(
  preview: Preview,
  previous: Field[],
  source?: Pick<Preview, "fields" | "signature">,
) {
  if (preview.sourceType === "app") {
    const changes: string[] = [];
    if (source && source.signature !== preview.signature)
      changes.push("远端 AI 应用参数已更新，请核对字段和默认值。");
    const fields = preview.fields.map((field) => {
      const old = previous.find(
        (item) =>
          item.slotId === field.slotId &&
          item.classType === field.classType &&
          item.kind === field.kind,
      );
      if (!old) return field;
      try {
        validateFieldValue({ ...field, required: false }, old.defaultValue);
        return { ...field, label: old.label, defaultValue: old.defaultValue };
      } catch {
        changes.push(`${field.label}的默认值已失效，已恢复远端默认值。`);
        return { ...field, label: old.label };
      }
    });
    return { fields, changes };
  }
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
