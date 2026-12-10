import type { ImageGenerationMode } from "@loomic/shared";
import { CapabilityImageSettings } from "../components/canvas/capability-image-settings";
import type { ImageModelInfo } from "../lib/server-api";
import type { ImageSettingsValue } from "./image-options";

export type ImageProviderSettingsProps = {
  surface?: "canvas" | "preference";
  disabled?: boolean;
  model: ImageModelInfo | undefined;
  value: ImageSettingsValue;
  mode?: ImageGenerationMode;
  onChange: (value: ImageSettingsValue) => void;
};

export function ImageProviderSettings(props: ImageProviderSettingsProps) {
  return <CapabilityImageSettings key={props.model?.id} {...props} />;
}
