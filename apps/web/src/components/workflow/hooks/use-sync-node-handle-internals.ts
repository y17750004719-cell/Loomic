import { useNodeId, useStore, useUpdateNodeInternals } from "@xyflow/react";
import { type RefObject, useLayoutEffect } from "react";

export function useNodeAuthoritativeSize(
  id: string,
  fallbackWidth: number,
  fallbackHeight: number,
) {
  // React Flow's measured dimensions can lag behind an explicit resize.
  const width = useStore((state) => state.nodeLookup?.get(id)?.width);
  const height = useStore((state) => state.nodeLookup?.get(id)?.height);
  return {
    width: width && Number.isFinite(width) && width > 0 ? width : fallbackWidth,
    height:
      height && Number.isFinite(height) && height > 0 ? height : fallbackHeight,
  };
}

function readSignature(frame: HTMLElement) {
  return JSON.stringify([
    frame.offsetWidth,
    frame.offsetHeight,
    Array.from(
      frame.querySelectorAll<HTMLElement>(".workflow-handle"),
      (port) => [
        port.dataset.handleid,
        port.dataset.handlepos,
        port.offsetLeft,
        port.offsetTop,
      ],
    ),
  ]);
}

export function useSyncNodeHandleInternals(
  frameRef: RefObject<HTMLElement | null>,
  {
    nodeId,
    observeMutations,
  }: { nodeId?: string; observeMutations?: boolean | undefined } = {},
) {
  const contextNodeId = useNodeId();
  const id = nodeId ?? contextNodeId;
  const updateNodeInternals = useUpdateNodeInternals();

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame || !id) return;
    let lastSignature = readSignature(frame);
    let pendingFrame: number | undefined;
    const schedule = () => {
      if (pendingFrame !== undefined) return;
      pendingFrame = requestAnimationFrame(() => {
        pendingFrame = undefined;
        const signature = readSignature(frame);
        if (signature === lastSignature) return;
        lastSignature = signature;
        updateNodeInternals(id);
      });
    };
    const resize =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(schedule);
    resize?.observe(frame);
    const mutations = observeMutations ? new MutationObserver(schedule) : null;
    mutations?.observe(frame, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    if (observeMutations) frame.addEventListener("load", schedule, true);
    return () => {
      resize?.disconnect();
      mutations?.disconnect();
      if (observeMutations) frame.removeEventListener("load", schedule, true);
      if (pendingFrame !== undefined) cancelAnimationFrame(pendingFrame);
    };
  }, [frameRef, id, observeMutations, updateNodeInternals]);
}
