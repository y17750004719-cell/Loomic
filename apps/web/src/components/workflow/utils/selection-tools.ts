import {
  Crop,
  Download,
  Eraser,
  Expand,
  Layers,
  Scissors,
  WandSparkles,
} from "lucide-react";
import { useEffect, useState } from "react";

export const selectionTools = {
  crop: { label: "裁剪", icon: Crop },
  cutout: { label: "抠图", icon: Scissors },
  erase: { label: "擦除", icon: Eraser },
  repaint: { label: "重绘", icon: WandSparkles },
  expand: { label: "扩图", icon: Expand },
  decompose: { label: "拆图层", icon: Layers },
  download: { label: "下载图片", icon: Download },
};
export type SelectionTool = keyof typeof selectionTools;
export const allSelectionTools = Object.keys(selectionTools) as SelectionTool[];
export const defaultSelectionTools = {
  pinned: allSelectionTools,
  showNames: false,
  seen: allSelectionTools,
};
export type SelectionToolPreference = Omit<
  typeof defaultSelectionTools,
  "seen"
> & { seen?: SelectionTool[] };
const legacyTools = allSelectionTools.filter(
  (tool) => tool !== "expand" && tool !== "decompose",
);

const storageKey = "loomic:selection-toolbar-preference";

function readPreference(): SelectionToolPreference {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return defaultSelectionTools;
    const { pinned, showNames, seen } = JSON.parse(raw);
    const next = Array.isArray(pinned)
      ? Array.from(
          new Set<SelectionTool>(
            pinned.filter((item) => allSelectionTools.includes(item)),
          ),
        )
      : [...allSelectionTools];
    const previouslySeen = Array.isArray(seen) ? seen : legacyTools;
    for (const tool of defaultSelectionTools.pinned) {
      if (previouslySeen.includes(tool) || next.includes(tool)) continue;
      const download = next.indexOf("download");
      next.splice(download < 0 ? next.length : download, 0, tool);
    }
    return {
      pinned: next,
      showNames: showNames === true,
      seen: allSelectionTools,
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
        localStorage.setItem(
          storageKey,
          JSON.stringify({ ...next, seen: allSelectionTools }),
        );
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
