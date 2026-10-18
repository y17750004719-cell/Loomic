// use-contenteditable.ts - Contenteditable DOM management and cursor operations

import { useCallback, useMemo, useRef } from "react";
import { readPlainText } from "../components/rich-text-dom";

export interface UseContenteditableReturn {
  editorRef: React.RefObject<HTMLDivElement | null>;
  focus: (range?: Range | null) => void;
  getValue: () => string;
  clear: () => void;
  rememberSelection: () => Range | null;
  getSelectionRange: () => Range | null;
  setSelectionRange: (range: Range) => void;
}

export function useContenteditable(): UseContenteditableReturn {
  const editorRef = useRef<HTMLDivElement>(null);
  const savedRangeRef = useRef<Range | null>(null);

  const getSelectionRange = useCallback(() => {
    const root = editorRef.current;
    const selection = window.getSelection();
    if (root && selection?.rangeCount) {
      const range = selection.getRangeAt(0);
      if (root.contains(range.commonAncestorContainer))
        return range.cloneRange();
    }
    return savedRangeRef.current?.cloneRange() ?? null;
  }, []);

  const rememberSelection = useCallback(() => {
    const range = getSelectionRange();
    if (range) savedRangeRef.current = range.cloneRange();
    return range;
  }, [getSelectionRange]);

  const setSelectionRange = useCallback((range: Range) => {
    const root = editorRef.current;
    if (!root || !root.contains(range.commonAncestorContainer)) return;
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    savedRangeRef.current = range.cloneRange();
  }, []);

  const focus = useCallback(
    (range?: Range | null) => {
      const root = editorRef.current;
      if (!root) return;
      root.focus({ preventScroll: true });
      const next = range ?? savedRangeRef.current;
      if (next && root.contains(next.commonAncestorContainer)) {
        setSelectionRange(next);
        return;
      }
      const end = document.createRange();
      end.selectNodeContents(root);
      end.collapse(false);
      setSelectionRange(end);
    },
    [setSelectionRange],
  );

  const getValue = useCallback(
    () => (editorRef.current ? readPlainText(editorRef.current) : ""),
    [],
  );

  const clear = useCallback(() => {
    editorRef.current?.replaceChildren();
    savedRangeRef.current = null;
  }, []);

  return useMemo(
    () => ({
      editorRef,
      focus,
      getValue,
      clear,
      rememberSelection,
      getSelectionRange,
      setSelectionRange,
    }),
    [
      clear,
      focus,
      getSelectionRange,
      getValue,
      rememberSelection,
      setSelectionRange,
    ],
  );
}
