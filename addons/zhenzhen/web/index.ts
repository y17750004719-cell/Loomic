import { zhenzhenPlugin } from "../addon.js";
import { ZHENZHEN_CONFIG } from "../config.js";
import {
  ZHENZHEN_IMAGE_RATIOS,
  calculateZhenzhenImageSize,
  getZhenzhenImageCapabilities,
  isZhenzhenImageModel,
  resolveZhenzhenImageOptions,
} from "../image-options.js";
import { normalizeLegacyImageOutputOptions } from "../legacy-image-options.js";
import {
  getZhenzhenImageOutputSummary,
  normalizeZhenzhenImageOutputOptions,
} from "./image-options.js";
import { ZhenzhenImageSettings } from "./image-settings.js";
import { ZhenzhenSettingsForm } from "./settings-form.js";
import {
  ownsVideo,
  prepareVideoRequest,
  requiresVideoPrompt,
  usesVideoFrames,
  videoFollowUps,
  videoProfile,
} from "./video-options.js";
import { ZhenzhenVideoSettings } from "./video-settings.js";
export const zhenzhenWebPlugin = {
  ...zhenzhenPlugin,
  SettingsForm: ZhenzhenSettingsForm,
  builtin: {
    ...ZHENZHEN_CONFIG,
    key: "builtin:zhenzhen",
    displayName: "ZHENZHEN",
    description: "ZHENZHEN chat, image and video generation",
  },
  ownsImage: isZhenzhenImageModel,
  ownsVideo,
  videoFollowUps,
  usesVideoFrames,
  videoProfile,
  requiresVideoPrompt,
  prepareVideoRequest,
  VideoSettings: ZhenzhenVideoSettings,
  resolveImageOptions: resolveZhenzhenImageOptions,
  calculateImageSize: calculateZhenzhenImageSize,
  getImageCapabilities: getZhenzhenImageCapabilities,
  imageRatios: ZHENZHEN_IMAGE_RATIOS,
  normalizeLegacyImageOutputOptions,
  imageOutputSummary: getZhenzhenImageOutputSummary,
  normalizeImageOutputOptions: normalizeZhenzhenImageOutputOptions,
  ImageSettings: ZhenzhenImageSettings,
};

export { zhenzhenWebPlugin as providerPlugin };
