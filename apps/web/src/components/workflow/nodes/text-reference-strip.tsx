import { SortableAttachmentStrip } from "@/components/ui/motif/sortable-attachment-strip";
import { FileText } from "lucide-react";
import { useState } from "react";
import type { OrderedTextReference } from "../utils/reference-order";
import { useWorkflowCanvas } from "../workflow-context";
import { TextReferencePreviewDialog } from "./text-reference-preview-dialog";

export function TextReferenceStrip({
  id,
  references,
  disabled,
}: {
  id: string;
  references: OrderedTextReference[];
  disabled: boolean;
}) {
  const { reorderNodeTextReferences, removeNodeTextReference } =
    useWorkflowCanvas();
  const [previewKey, setPreviewKey] = useState<string>();
  const preview = references.find(({ key }) => key === previewKey);
  return (
    <>
      <SortableAttachmentStrip
        label="参考文本"
        items={references.map((reference, index) => ({
          id: reference.key,
          name: reference.label,
          title: reference.summary || "空文本",
          badge: !reference.summary
            ? "空"
            : references.length > 1
              ? `T${index + 1}`
              : undefined,
          icon: (
            <FileText
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
          ),
          size: "md",
          onPreview: () => setPreviewKey(reference.key),
          ...(!disabled &&
            removeNodeTextReference && {
              onRemove: () => removeNodeTextReference(id, reference.key),
            }),
        }))}
        onReorder={
          !disabled && reorderNodeTextReferences
            ? (from, to) => reorderNodeTextReferences(id, from, to)
            : undefined
        }
      />
      {preview && (
        <TextReferencePreviewDialog
          key={preview.key}
          reference={preview}
          onClose={() => setPreviewKey(undefined)}
        />
      )}
    </>
  );
}
