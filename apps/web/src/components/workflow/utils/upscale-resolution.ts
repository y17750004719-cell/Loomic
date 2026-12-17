import {
  type ImageUpscaleResolution,
  upscaleResolutionSchema,
} from "@loomic/shared";
import { useCallback, useEffect, useState } from "react";

const storageKey = "loomic:image-upscale-resolution:v1";
const eventName = "loomic:image-upscale-resolution";

function readResolution(): ImageUpscaleResolution | undefined {
  try {
    const value = localStorage.getItem(storageKey);
    return upscaleResolutionSchema.safeParse(value).data;
  } catch {
    return undefined;
  }
}

export function useLastUpscaleResolution() {
  const [lastResolution, setLastResolution] = useState(readResolution);
  useEffect(() => {
    const sync = (event: Event) => {
      if (event instanceof StorageEvent) {
        if (event.key !== storageKey) return;
        setLastResolution(
          upscaleResolutionSchema.safeParse(event.newValue).data,
        );
      } else {
        const value = (event as CustomEvent<unknown>).detail;
        setLastResolution(upscaleResolutionSchema.safeParse(value).data);
      }
    };
    window.addEventListener("storage", sync);
    window.addEventListener(eventName, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(eventName, sync);
    };
  }, []);
  const saveLastResolution = useCallback(
    (resolution: ImageUpscaleResolution) => {
      setLastResolution(resolution);
      try {
        localStorage.setItem(storageKey, resolution);
      } catch {
        // Storage can be unavailable in private browsing contexts.
      }
      window.dispatchEvent(new CustomEvent(eventName, { detail: resolution }));
    },
    [],
  );
  return { lastResolution, saveLastResolution };
}
