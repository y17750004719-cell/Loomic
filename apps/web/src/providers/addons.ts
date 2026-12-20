import { ModelPicker } from "@/components/model-picker";
import { ModelsList } from "@/components/models-list";
import { parseModelListText } from "@/components/providers/parse-model-list";
import {
  ProviderApiKeyField,
  ProviderModelsField,
} from "@/components/providers/provider-fields";
import { ProviderProxyFields } from "@/components/providers/provider-proxy-fields";
import { Button } from "@/components/ui/button";
import {
  type ConfirmDialogOptions,
  useConfirmDialog,
} from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/switch";
import { getServerBaseUrl } from "@/lib/env";
import {
  type ProviderSettingsConnection,
  type ProviderSettingsPatch,
  fetchAvailableModels,
  fetchModelsFromTemporaryConnection,
} from "@/lib/provider-settings-api";
import { useCallback } from "react";
import { type ComponentType, Fragment, createElement } from "react";
import { discoveredProviderAddons } from "./generated-addons";

const settingsHost = {
  ProviderProxyFields,
  ModelPicker,
  ModelsList,
  Button,
  ProviderApiKeyField,
  ProviderModelsField,
  Switch,
  parseModelListText,
  fetchAvailableModels,
  fetchModelsFromTemporaryConnection,
};
type SettingsProps = {
  connections: ProviderSettingsConnection[];
  token: string | undefined;
  onSave: (values: ProviderSettingsPatch[]) => Promise<void>;
};
type AddonRequestSettingsProps = SettingsProps & {
  ProviderProxyFields: typeof ProviderProxyFields;
  Switch: typeof Switch;
  request: <T>(path: string, body?: unknown) => Promise<T>;
  confirm: (options: ConfirmDialogOptions) => Promise<boolean>;
};
type HostedSettingsProps = SettingsProps & { host: typeof settingsHost };
function useAddonRequest(addonId: string, token: string | undefined) {
  return useCallback(
    async <T>(path: string, body?: unknown) => {
      if (!token) throw new Error("请先登录。");
      const response = await fetch(
        `${getServerBaseUrl()}/api/${addonId}/${path}`,
        {
          method: body === undefined ? "GET" : "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
      );
      const result = await response.json();
      if (!response.ok)
        throw Object.assign(new Error(result.message ?? "插件请求失败。"), {
          status: response.status,
        });
      return result as T;
    },
    [addonId, token],
  );
}
export const providerAddons = discoverSettings();
function discoverSettings() {
  return discoveredProviderAddons.map((addon) => {
    if (
      "settingsRequires" in addon &&
      addon.settingsRequires === "addon-request"
    ) {
      return {
        ...addon,
        SettingsForm: function AddonRequestSettings(props: SettingsProps) {
          const request = useAddonRequest(addon.manifest.id, props.token);
          const { confirm, dialog } = useConfirmDialog();
          const Form =
            addon.SettingsForm as unknown as ComponentType<AddonRequestSettingsProps>;
          return createElement(
            Fragment,
            null,
            dialog,
            createElement(Form, {
              ...props,
              request,
              confirm,
              ProviderProxyFields,
              Switch,
            }),
          );
        },
      };
    }
    const Form =
      addon.SettingsForm as unknown as ComponentType<HostedSettingsProps>;
    return {
      ...addon,
      SettingsForm: (props: SettingsProps) =>
        createElement(Form, { ...props, host: settingsHost }),
    };
  });
}
export const mediaAddons = providerAddons.filter(
  (addon) => "ownsImage" in addon,
);
export function getImageAddon(model: unknown) {
  return mediaAddons.find((a) => a.ownsImage(model));
}
export function getVideoAddon(model: unknown) {
  return mediaAddons.find((a) => a.ownsVideo(model));
}
export const imageActionAdapters = providerAddons.flatMap((addon) =>
  "imageActions" in addon ? [addon.imageActions] : [],
);
