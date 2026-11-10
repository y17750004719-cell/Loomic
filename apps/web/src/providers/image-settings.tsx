import type { ImageOutputOptions } from "@loomic/shared";
import type { ImageModelInfo } from "../lib/server-api";
import { OpenAIImageSettings } from "./openai/image-settings";
import { ZhenzhenImageSettings } from "./zhenzhen/image-settings";

export type ImageProviderSettingsProps = {
  model: ImageModelInfo | undefined;
  value: ImageOutputOptions;
  quality?: string;
  onChange: (value: ImageOutputOptions) => void;
};

export function ImageProviderSettings(props: ImageProviderSettingsProps) {
  if (props.model?.optionsProvider === "zhenzhen")
    return <ZhenzhenImageSettings {...props} />;
  if (
    props.model?.optionsProvider === "openai" &&
    props.model.supportsOutputFormat
  )
    return <OpenAIImageSettings {...props} />;
  return null;
}
