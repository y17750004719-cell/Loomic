import { type RefObject, createContext, useContext } from "react";

export const ComposerBoundaryContext = createContext<{
  boundaryRef: RefObject<HTMLDivElement | null>;
} | null>(null);

export function useComposerBoundary() {
  return useContext(ComposerBoundaryContext)?.boundaryRef.current ?? undefined;
}
