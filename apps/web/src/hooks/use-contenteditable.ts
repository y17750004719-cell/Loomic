// use-contenteditable.ts - Contenteditable DOM management and cursor operations

import { useRef, useCallback } from "react";

export interface UseContenteditableOptions {
  onValueChange?: ((value: string) => void) | undefined;
  onKeyDown?: ((e: React.KeyboardEvent) => void) | undefined;
}

export interface UseContenteditableReturn {
  editorRef: React.RefObject<HTMLDivElement | null>;
  focus: () => void;
  getValue: () => string;
  clear: () => void;
  insertTextAtCursor: (text: string) => void;
  deleteLastCharacter: () => boolean;
  getCursorPosition: () => { node: Node; offset: number } | null;
  setCursorPosition: (node: Node, offset: number) => void;
}

export function useContenteditable(
  options: UseContenteditableOptions = {}
): UseContenteditableReturn {
  const editorRef = useRef<HTMLDivElement>(null);

  const focus = useCallback(() => {
    if (!editorRef.current) return;
    editorRef.current.focus();

    // Move cursor to end
    const range = document.createRange();
    const sel = window.getSelection();
    range.selectNodeContents(editorRef.current);
    range.collapse(false);
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, []);

  const getValue = useCallback(() => {
    if (!editorRef.current) return "";
    return editorRef.current.textContent || "";
  }, []);

  const clear = useCallback(() => {
    if (!editorRef.current) return;
    editorRef.current.innerHTML = "";
    options.onValueChange?.("");
  }, [options]);

  const insertTextAtCursor = useCallback(
    (text: string) => {
      if (!editorRef.current) return;

      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;

      const range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(document.createTextNode(text));

      // Move cursor after inserted text
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);

      options.onValueChange?.(getValue());
    },
    [getValue, options]
  );

  const deleteLastCharacter = useCallback((): boolean => {
    if (!editorRef.current) return false;

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return false;

    const range = sel.getRangeAt(0);
    if (!range.collapsed) return false;

    // Check if at start
    if (
      range.startOffset === 0 &&
      range.startContainer === editorRef.current
    ) {
      return false;
    }

    // Delete previous character
    range.setStart(range.startContainer, Math.max(0, range.startOffset - 1));
    range.deleteContents();

    options.onValueChange?.(getValue());
    return true;
  }, [getValue, options]);

  const getCursorPosition = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;

    const range = sel.getRangeAt(0);
    return {
      node: range.startContainer,
      offset: range.startOffset,
    };
  }, []);

  const setCursorPosition = useCallback((node: Node, offset: number) => {
    const range = document.createRange();
    const sel = window.getSelection();

    range.setStart(node, offset);
    range.collapse(true);

    sel?.removeAllRanges();
    sel?.addRange(range);
  }, []);

  return {
    editorRef,
    focus,
    getValue,
    clear,
    insertTextAtCursor,
    deleteLastCharacter,
    getCursorPosition,
    setCursorPosition,
  };
}
