import type { ImageOutputOptions } from "@loomic/shared";
import type { ImageModelInfo } from "../lib/server-api";
import { OpenAIImageSettings } from "./openai/image-settings";

export type ImageProviderSettingsProps = {
  model: ImageModelInfo | undefined;
  value: ImageOutputOptions;
  onChange: (value: ImageOutputOptions) => void;
};

export function ImageProviderSettings(props: ImageProviderSettingsProps) {
  if (props.model?.optionsProvider === "openai")
    return <OpenAIImageSettings {...props} />;
  return null;
}
