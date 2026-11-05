import type { ExcalidrawElement, ExcalidrawFile } from "./excalidraw-types";

export type CanvasImageItem = {
  kind: "canvas-image";
  id: string;
  name: string;
  thumbnailUrl: string;
  assetId: string;
  url: string;
  mimeType: string;
};

export function getCanvasImageItems(
  elements: readonly ExcalidrawElement[],
  files: Record<string, ExcalidrawFile>,
  storedFiles: Record<string, Record<string, unknown>>,
): CanvasImageItem[] {
  let index = 0;
  return elements.flatMap((element) => {
    if (element.type !== "image" || element.isDeleted || !element.fileId)
      return [];
    index++;
    const file = files[element.fileId];
    const stored = storedFiles[element.fileId];
    const url =
      file?.dataURL ||
      (typeof stored?.storageUrl === "string" ? stored.storageUrl : "");
    if (!url || url.startsWith("oss://")) return [];
    return [
      {
        kind: "canvas-image" as const,
        id: element.id,
        name:
          element.customData?.title ||
          element.customData?.label ||
          `Image ${index}`,
        thumbnailUrl: url,
        assetId: element.id,
        url,
        mimeType:
          file?.mimeType ??
          (typeof stored?.mimeType === "string"
            ? stored.mimeType
            : "image/png"),
      },
    ];
  });
}

export type CanvasSelectedElement = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  fileId?: string;
  dataUrl?: string;
  name?: string;
  mimeType?: string;
  storageUrl?: string;
};

export function convertSelectedElements(
  elements: readonly ExcalidrawElement[],
  files: Record<string, ExcalidrawFile>,
  storedFiles: Record<string, Record<string, unknown>>,
  selectedIds?: Record<string, boolean>,
): CanvasSelectedElement[] {
  const imageItems = new Map(
    getCanvasImageItems(elements, files, storedFiles).map((item) => [
      item.id,
      item,
    ]),
  );
  return elements
    .filter((element) => selectedIds?.[element.id] && !element.isDeleted)
    .map((element) => {
      const selectedElement: CanvasSelectedElement = {
        id: element.id,
        type: element.type,
        x: element.x ?? 0,
        y: element.y ?? 0,
        width: element.width ?? 0,
        height: element.height ?? 0,
      };
      if (element.type === "text" && element.text)
        selectedElement.text = element.text;
      if (element.type === "image" && element.fileId) {
        selectedElement.fileId = element.fileId;
        const imageItem = imageItems.get(element.id);
        if (imageItem) {
          selectedElement.name = imageItem.name;
          selectedElement.mimeType = imageItem.mimeType;
        }
        const file = files[element.fileId];
        if (file?.dataURL) selectedElement.dataUrl = file.dataURL;
        const customData = element.customData;
        if (customData && typeof customData === "object") {
          const storageUrl = (customData as Record<string, unknown>).storageUrl;
          const title = (customData as Record<string, unknown>).title;
          if (typeof storageUrl === "string")
            selectedElement.storageUrl = storageUrl;
          if (typeof title === "string") selectedElement.name = title;
        }
        const initial = storedFiles[element.fileId];
        if (
          !selectedElement.storageUrl &&
          typeof initial?.storageUrl === "string"
        )
          selectedElement.storageUrl = initial.storageUrl;
        if (typeof initial?.mimeType === "string")
          selectedElement.mimeType = initial.mimeType;
        if (typeof file?.mimeType === "string")
          selectedElement.mimeType = file.mimeType;
      }
      return selectedElement;
    });
}
