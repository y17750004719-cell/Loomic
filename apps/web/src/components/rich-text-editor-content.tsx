import React, { useEffect } from "react";

interface RichTextEditorContentProps {
  editorRef: React.RefObject<HTMLDivElement | null>;
  placeholder?: string;
  onInput: (e: React.FormEvent<HTMLDivElement>) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onPaste: (e: React.ClipboardEvent<HTMLDivElement>) => void;
  onKeyUp?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onCompositionStart?: (e: React.CompositionEvent<HTMLDivElement>) => void;
  onCompositionEnd?: (e: React.CompositionEvent<HTMLDivElement>) => void;
  onMouseUp?: (e: React.MouseEvent<HTMLDivElement>) => void;
  onFocus?: (e: React.FocusEvent<HTMLDivElement>) => void;
  onBlur?: (e: React.FocusEvent<HTMLDivElement>) => void;
  onMouseOver?: (e: React.MouseEvent<HTMLDivElement>) => void;
  onFocusCapture?: (e: React.FocusEvent<HTMLDivElement>) => void;
  onMouseLeave?: (e: React.MouseEvent<HTMLDivElement>) => void;
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
  disabled?: boolean;
  className?: string;
}

/** The editor owns all inline nodes; this component only provides the editable surface. */
export const RichTextEditorContent = React.memo(function RichTextEditorContent({
  editorRef,
  placeholder = "Type @ to mention or / for commands...",
  onInput,
  onKeyDown,
  onPaste,
  onKeyUp,
  onCompositionStart,
  onCompositionEnd,
  onMouseUp,
  onFocus,
  onBlur,
  onMouseOver,
  onFocusCapture,
  onMouseLeave,
  onClick,
  disabled = false,
  className = "",
}: RichTextEditorContentProps) {
  useEffect(() => {
    editorRef.current?.setAttribute("placeholder", placeholder);
  }, [editorRef, placeholder]);

  return (
    <div
      ref={editorRef}
      contentEditable={!disabled}
      role="textbox"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      aria-multiline="true"
      className={`min-h-[48px] max-h-60 overflow-y-auto resize-none bg-transparent px-1 text-sm leading-[1.8] text-foreground focus:outline-none [&::-webkit-scrollbar]:hidden ${className}`}
      onInput={onInput}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onCompositionStart={onCompositionStart}
      onCompositionEnd={onCompositionEnd}
      onMouseUp={onMouseUp}
      onFocus={onFocus}
      onBlur={onBlur}
      onMouseOver={onMouseOver}
      onFocusCapture={onFocusCapture}
      onMouseLeave={onMouseLeave}
      onClick={onClick}
      onPaste={onPaste}
      data-placeholder={placeholder}
      suppressContentEditableWarning
      style={{ scrollbarWidth: "none" }}
    />
  );
});

RichTextEditorContent.displayName = "RichTextEditorContent";
