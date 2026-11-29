import type { ImageGenerationMode } from "@loomic/shared";
import type { ImageModelInfo } from "../lib/server-api";
import { getOptionsAddon } from "./addons";
import type { ImageSettingsValue } from "./image-options";
import { OpenAIImageSettings } from "./openai/image-settings";

export type ImageProviderSettingsProps = {
  surface?: "canvas" | "preference";
  disabled?: boolean;
  model: ImageModelInfo | undefined;
  value: ImageSettingsValue;
  quality?: string;
  mode?: ImageGenerationMode;
  onChange: (value: ImageSettingsValue) => void;
};

export function ImageProviderSettings(props: ImageProviderSettingsProps) {
  const addon = getOptionsAddon(props.model?.optionsProvider);
  if (addon) return <addon.ImageSettings {...props} />;
  if (
    props.model?.optionsProvider === "openai" &&
    props.model.supportsOutputFormat
  )
    return <OpenAIImageSettings {...props} />;
  return null;
}
