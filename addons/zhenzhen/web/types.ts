import type {
  ImageGenerationOptions,
  ImageModelCapabilities,
  ImageOutputOptions,
} from "../image-types.js";
export type ImageSettingsValue = ImageOutputOptions &
  Pick<ImageGenerationOptions, "quality">;
export interface ImageModelInfo {
  id: string;
  model?: string;
  imageCapabilities?: ImageModelCapabilities;
  supportsOutputFormat?: boolean;
}
export interface ImageProviderSettingsProps {
  model: ImageModelInfo | undefined;
  value: ImageSettingsValue;
  quality?: string;
  onChange(value: ImageSettingsValue): void;
}
