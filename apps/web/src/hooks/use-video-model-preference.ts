"use client";

import { parseStoredVideoPreference } from "@loomic/shared";
import {
  isVideoPreferenceModel,
  sanitizeVideoPreferenceForModel,
} from "../lib/media-preference-sanitize";
import { fetchVideoModels } from "../lib/server-api";
import {
  createMediaPreferenceStore,
  useMediaPreference,
} from "./use-media-preference";

const store = createMediaPreferenceStore(
  "loomic:video-model-preference",
  parseStoredVideoPreference,
);
async function fetchCatalog() {
  const { models } = await fetchVideoModels();
  return { models: models.filter(isVideoPreferenceModel) };
}
export function useVideoModelPreference(open = false, loadCatalog = true) {
  const state = useMediaPreference(
    store,
    fetchCatalog,
    sanitizeVideoPreferenceForModel,
    open,
    loadCatalog,
  );
  return { ...state, activeVideoGenerationPreference: state.activePreference };
}
