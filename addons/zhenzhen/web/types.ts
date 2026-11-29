import type {
  ImageGenerationOptions,
  ImageModelCapabilities,
  ImageOutputOptions,
} from "../image-types.js";
export type ImageSettingsValue = ImageOutputOptions &
  Pick<ImageGenerationOptions, "quality" | "aspectRatio" | "resolution"> & {
    size?: string | undefined;
    inputFidelity?: "high" | "low" | undefined;
  };
export interface ImageModelInfo {
  id: string;
  model?: string;
  imageCapabilities?: ImageModelCapabilities;
  supportsOutputFormat?: boolean;
}
export interface ImageProviderSettingsProps {
  surface?: "canvas" | "preference";
  disabled?: boolean;
  model: ImageModelInfo | undefined;
  value: ImageSettingsValue;
  quality?: string;
  onChange(value: ImageSettingsValue): void;
}
