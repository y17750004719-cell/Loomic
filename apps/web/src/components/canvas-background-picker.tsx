"use client";

import { useEffect, useRef, useState } from "react";
import { HexColorPicker } from "react-colorful";

import { CanvasPopover } from "./canvas-popover";

const BG_PRESETS = [
  "transparent",
  "#000000",
  "#FFFFFF",
  "#d3f256",
  "#6C5CE7",
  "#00B894",
  "#FD79A8",
  "#0984E3",
] as const;

const CHECKER_STYLE: React.CSSProperties = {
  backgroundImage:
    "linear-gradient(45deg,#ccc 25%,transparent 25%),linear-gradient(-45deg,#ccc 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#ccc 75%),linear-gradient(-45deg,transparent 75%,#ccc 75%)",
  backgroundSize: "8px 8px",
  backgroundPosition: "0 0,0 4px,4px -4px,-4px 0px",
};

export function CanvasBackgroundPicker({
  color,
  open,
  onOpenChange,
  onApply,
}: {
  color: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApply: (color: string) => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [hexInput, setHexInput] = useState(
    color === "transparent" ? "" : color.replace(/^#/, "").toUpperCase(),
  );
  useEffect(() => {
    setHexInput(
      color === "transparent" ? "" : color.replace(/^#/, "").toUpperCase(),
    );
  }, [color]);

  const handleHexSubmit = () => {
    const raw = hexInput.trim().replace(/^#/, "");
    if (
      /^[0-9a-fA-F]{6}$/.test(raw) &&
      `#${raw}`.toLowerCase() !== color.toLowerCase()
    )
      onApply(`#${raw}`);
  };
  const handleApplyColor = (nextColor: string) => {
    onApply(nextColor);
    if (nextColor !== "transparent")
      setHexInput(nextColor.replace(/^#/, "").toUpperCase());
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        onClick={() => onOpenChange(!open)}
        aria-label="Background color"
      >
        {color === "transparent" ? (
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className="h-4 w-4 rounded-full"
          >
            <rect width="8" height="8" fill="#ccc" />
            <rect x="8" y="8" width="8" height="8" fill="#ccc" />
            <rect x="8" width="8" height="8" fill="#fff" />
            <rect y="8" width="8" height="8" fill="#fff" />
          </svg>
        ) : (
          <span
            className="block h-4 w-4 rounded-full border border-border"
            style={{ backgroundColor: color }}
          />
        )}
      </button>
      <CanvasPopover
        open={open}
        triggerRef={buttonRef}
        onClose={() => onOpenChange(false)}
        className="w-[260px] rounded-2xl p-3"
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-foreground">
              画布背景色
            </span>
            <button
              type="button"
              className="flex h-5 w-5 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground"
              onClick={() => onOpenChange(false)}
              aria-label="Close color picker"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="h-3.5 w-3.5"
              >
                <path
                  d="m4.5 4.5 7 7m0-7-7 7"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
          <div className="-mx-3 h-px bg-border" />
          <HexColorPicker
            color={color === "transparent" ? "#FFFFFF" : color}
            onChange={handleApplyColor}
            style={{ width: "100%", height: 160 }}
          />
          <div className="flex flex-wrap items-center gap-2">
            {BG_PRESETS.map((hex) => (
              <button
                key={hex}
                type="button"
                className={`h-6 w-6 shrink-0 rounded-full border transition-transform hover:scale-110 ${color === hex ? "border-foreground ring-1 ring-foreground ring-offset-1 ring-offset-card" : "border-border"}`}
                style={
                  hex === "transparent"
                    ? CHECKER_STYLE
                    : { backgroundColor: hex }
                }
                onClick={() => handleApplyColor(hex)}
                aria-label={`Set background to ${hex}`}
              />
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <div className="flex flex-1 items-center overflow-hidden rounded-lg border border-border bg-muted">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center text-xs text-muted-foreground">
                #
              </span>
              <input
                type="text"
                aria-label="背景色十六进制值"
                value={hexInput}
                onChange={(event) => {
                  const value = event.target.value
                    .replace(/[^0-9a-fA-F]/g, "")
                    .slice(0, 6);
                  setHexInput(value.toUpperCase());
                }}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === "Enter") handleHexSubmit();
                }}
                onBlur={handleHexSubmit}
                maxLength={6}
                className="h-7 flex-1 border-none bg-transparent text-xs text-foreground outline-none"
              />
            </div>
            <div className="flex items-center overflow-hidden rounded-lg border border-border bg-muted">
              <input
                type="text"
                value="100"
                readOnly
                className="h-7 w-8 border-none bg-transparent text-center text-xs text-foreground outline-none"
              />
              <span className="flex h-7 w-6 shrink-0 items-center justify-center pr-1 text-xs text-muted-foreground">
                %
              </span>
            </div>
          </div>
        </div>
      </CanvasPopover>
    </>
  );
}
