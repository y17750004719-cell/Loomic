import { Crop, Download, Eraser, Scissors, WandSparkles } from "lucide-react";
import { useEffect, useState } from "react";

export const selectionTools = {
  crop: { label: "裁剪", icon: Crop },
  cutout: { label: "抠图", icon: Scissors, WandSparkles },
  erase: { label: "擦除", icon: Eraser },
  repaint: { label: "重绘", icon: WandSparkles },
  download: { label: "下载图片", icon: Download },
};
export type SelectionTool = keyof typeof selectionTools;
export const allSelectionTools = Object.keys(selectionTools) as SelectionTool[];
export const defaultSelectionTools = {
  pinned: allSelectionTools,
  showNames: false,
};
export type SelectionToolPreference = typeof defaultSelectionTools;

const storageKey = "loomic:selection-toolbar-preference";

function readPreference(): SelectionToolPreference {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return defaultSelectionTools;
    const { pinned, showNames } = JSON.parse(raw);
    return {
      pinned: Array.isArray(pinned)
        ? [
            ...new Set(
              pinned.filter((item) => allSelectionTools.includes(item)),
            ),
          ]
        : allSelectionTools,
      showNames: showNames === true,
    };
  } catch {
    return defaultSelectionTools;
  }
}

export function useSelectionTools() {
  const [preference, setPreference] = useState(readPreference);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null)
        setPreference(readPreference());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  return {
    preference,
    setPreference(next: SelectionToolPreference) {
      setPreference(next);
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // The current canvas can still use the preference with storage blocked.
      }
    },
  };
}

export function moveSelectionTool(
  pinned: SelectionTool[],
  tool: SelectionTool,
  index: number,
) {
  const from = pinned.indexOf(tool);
  if (from < 0 || index < 0 || index >= pinned.length || index === from)
    return pinned;
  const next = pinned.slice();
  next.splice(from, 1);
  next.splice(index, 0, tool);
  return next;
}
