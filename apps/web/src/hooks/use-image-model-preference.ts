"use client";

import { parseStoredImagePreference } from "@loomic/shared";
import { sanitizeImagePreferenceForModel } from "../lib/media-preference-sanitize";
import { fetchImageModels } from "../lib/server-api";
import {
  createMediaPreferenceStore,
  useMediaPreference,
} from "./use-media-preference";

const store = createMediaPreferenceStore(
  "loomic:image-model-preference",
  parseStoredImagePreference,
);
export function useImageModelPreference(open = false, loadCatalog = true) {
  const state = useMediaPreference(
    store,
    fetchImageModels,
    sanitizeImagePreferenceForModel,
    open,
    loadCatalog,
  );
  return { ...state, activeImageGenerationPreference: state.activePreference };
}
