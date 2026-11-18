import { ModelPicker } from "@/components/model-picker";
import { ModelsList } from "@/components/models-list";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  fetchAvailableModels,
  fetchModelsFromTemporaryConnection,
} from "@/lib/provider-settings-api";
import { defineProviderPlugins } from "@loomic/addon-sdk";
import { type ComponentProps, createElement } from "react";
import { discoveredProviderAddons } from "./generated-addons";

const settingsHost = {
  ModelPicker,
  ModelsList,
  Button,
  Input,
  fetchAvailableModels,
  fetchModelsFromTemporaryConnection,
};
export const providerAddons = defineProviderPlugins(
  discoveredProviderAddons.map((addon) => ({
    ...addon,
    SettingsForm: (
      props: Omit<ComponentProps<typeof addon.SettingsForm>, "host">,
    ) => createElement(addon.SettingsForm, { ...props, host: settingsHost }),
  })),
);
export function getImageAddon(model: unknown) {
  return providerAddons.find((addon) => addon.ownsImage(model));
}
export function getOptionsAddon(provider: string | undefined) {
  return providerAddons.find((addon) => addon.manifest.id === provider);
}

export function getVideoAddon(model: unknown) {
  return providerAddons.find((addon) => addon.ownsVideo(model));
}
