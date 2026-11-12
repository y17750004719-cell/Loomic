import type { ImageGeneratorPanelProps } from "@/components/canvas/image-generator-panel";
import {
  fetchAsDataURL,
  getConnectedImageInputsWithIds,
} from "@/lib/canvas-elements";
import {
  type PersistedImageGeneratorReference,
  updateImageGeneratorElement,
} from "@/lib/canvas-image-generator";
import { getAssetUrl, uploadFile } from "@/lib/server-api";
import { filterCanvasConnections, getCanvasConnections } from "@loomic/shared";
import { useCallback, useEffect, useRef, useState } from "react";
type ReferenceImage = PersistedImageGeneratorReference & { dataUrl: string };

function readPersistedReferences(
  value: unknown,
): PersistedImageGeneratorReference[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap<PersistedImageGeneratorReference>((entry) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry))
      return [];
    const reference = entry as Record<string, unknown>;
    if (typeof reference.id !== "string" || !reference.id) return [];
    if (typeof reference.connectionId === "string" && reference.connectionId)
      return [{ id: reference.id, connectionId: reference.connectionId }];
    if (typeof reference.assetId === "string" && reference.assetId)
      return [{ id: reference.id, assetId: reference.assetId }];
    return [];
  });
}

export function useImageGeneratorReferences({
  elementId,
  data,
  excalidrawApi,
  accessToken,
  projectId,
  canvasId,
  connections,
}: Pick<
  ImageGeneratorPanelProps,
  | "elementId"
  | "data"
  | "excalidrawApi"
  | "accessToken"
  | "projectId"
  | "canvasId"
  | "connections"
>) {
  const [refImages, setRefImages] = useState<ReferenceImage[]>(() =>
    readPersistedReferences(data.referenceImages).map((reference) => ({
      ...reference,
      dataUrl: "",
    })),
  );
  const refImagesRef = useRef(refImages);
  const mountedRef = useRef(true);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [referenceError, setReferenceError] = useState<string | null>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const storeImages = useCallback(
    (images: ReferenceImage[], persist = false) => {
      refImagesRef.current = images;
      if (mountedRef.current) setRefImages(images);
      if (persist)
        updateImageGeneratorElement(excalidrawApi, elementId, {
          referenceImages: images.map(
            ({ dataUrl: _, ...reference }) => reference,
          ),
        });
    },
    [excalidrawApi, elementId],
  );
  useEffect(() => {
    let cancelled = false;

    const elements = excalidrawApi.getSceneElements();
    const connectedInputs = (
      connections
        ? filterCanvasConnections(elements, connections)
        : getCanvasConnections(elements)
    ).filter(
      (input) => input.toElementId === elementId && input.dataType === "image",
    );

    const storedReferences =
      data.referenceImages === undefined
        ? refImagesRef.current.map(({ dataUrl: _, ...reference }) => reference)
        : readPersistedReferences(data.referenceImages);
    const references = storedReferences.filter(
      (image) =>
        !image.connectionId ||
        connectedInputs.some((input) => input.id === image.connectionId),
    );
    references.push(
      ...connectedInputs
        .filter(
          (input) =>
            !references.some(
              (reference) => reference.connectionId === input.id,
            ),
        )
        .map(({ id }) => ({ id: `connection:${id}`, connectionId: id })),
    );
    const referencesChanged =
      JSON.stringify(storedReferences) !== JSON.stringify(references);
    const existingImages = new Map(
      refImagesRef.current.map((image) => [image.id, image]),
    );
    storeImages(
      references.map((reference) => ({
        ...reference,
        dataUrl: existingImages.get(reference.id)?.dataUrl ?? "",
      })),
      referencesChanged,
    );

    void Promise.allSettled(
      references.map(async (reference) => {
        const existing = existingImages.get(reference.id);
        if (!reference.connectionId && existing?.dataUrl) return existing;
        const url = reference.connectionId
          ? getConnectedImageInputsWithIds(
              excalidrawApi,
              elementId,
              connectedInputs.filter(
                (input) => input.id === reference.connectionId,
              ),
            )[0]?.url
          : reference.assetId
            ? (await getAssetUrl(accessToken, reference.assetId)).url
            : undefined;
        if (!url) throw new Error("参考图资源不可用");
        return {
          ...reference,
          dataUrl: url.startsWith("data:") ? url : await fetchAsDataURL(url),
        };
      }),
    ).then((results) => {
      if (cancelled) return;
      const loadedImages = new Map(
        results.flatMap((result) =>
          result.status === "fulfilled"
            ? [[result.value.id, result.value] as const]
            : [],
        ),
      );
      storeImages(
        refImagesRef.current.map(
          (image) => loadedImages.get(image.id) ?? image,
        ),
      );
      setReferenceError(
        results.some((result) => result.status === "rejected")
          ? "部分参考图加载失败，请重新打开面板重试。"
          : null,
      );
    });

    return () => {
      cancelled = true;
    };
  }, [
    connections,
    elementId,
    excalidrawApi,
    accessToken,
    data.referenceImages,
    storeImages,
  ]);

  const uploadReferences = async (files: File[]) => {
    if (!projectId || !canvasId) {
      setUploadError("当前画布信息不可用，无法保存参考图。");
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      const results = await Promise.allSettled(
        files.map(async (file) => {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () =>
              typeof reader.result === "string"
                ? resolve(reader.result)
                : reject(new Error("参考图读取失败"));
            reader.onerror = () =>
              reject(reader.error ?? new Error("参考图读取失败"));
            reader.readAsDataURL(file);
          });
          const { asset } = await uploadFile(
            accessToken,
            file,
            projectId,
            canvasId,
          );
          return {
            id: `asset:${asset.id}`,
            assetId: asset.id,
            dataUrl,
          };
        }),
      );
      const uploadedImages = results.flatMap((result) =>
        result.status === "fulfilled" ? [result.value] : [],
      );
      const failed = results.some((result) => result.status === "rejected");
      const element = excalidrawApi
        .getSceneElements()
        .find(
          (element) =>
            element.id === elementId &&
            !element.isDeleted &&
            element.customData?.type === "image-generator",
        );
      if (uploadedImages.length > 0 && element) {
        const currentImages =
          !mountedRef.current &&
          element.customData?.referenceImages !== undefined
            ? readPersistedReferences(element.customData.referenceImages).map(
                (reference) => ({ ...reference, dataUrl: "" }),
              )
            : refImagesRef.current;
        storeImages([...currentImages, ...uploadedImages], true);
      }
      if (failed && mountedRef.current)
        setUploadError("部分参考图上传失败，请重试。");
    } finally {
      if (mountedRef.current) setUploading(false);
    }
  };

  return {
    refImages,
    refImagesRef,
    storeImages,
    uploading,
    uploadError,
    referenceError,
    uploadReferences,
  };
}
