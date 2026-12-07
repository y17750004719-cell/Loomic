import {
  getProviderModelGroupLabel,
  groupProviderModels,
} from "@/lib/model-grouping";
import type { ImageModelInfo, VideoModelInfo } from "@/lib/server-api";
import type { ModelSelectGroup } from "../ui/motif/model-select";
import { ProviderModelLogo } from "../ui/motif/provider-model-logo";

export function mediaModelGroups(
  models: readonly (ImageModelInfo | VideoModelInfo)[],
): ModelSelectGroup[] {
  return Array.from(groupProviderModels(models), ([id, group]) => {
    const first = group[0];
    return {
      id,
      label: first ? getProviderModelGroupLabel(first) : id,
      ...(first ? { provider: first } : {}),
      models: group.map((model) => ({
        id: model.id,
        name: model.displayName,
        description: model.description,
        icon: <ProviderModelLogo model={model} />,
      })),
    };
  });
}
