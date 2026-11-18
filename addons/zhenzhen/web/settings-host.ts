import type { AddonConnection } from "@loomic/addon-sdk";
import type {
  ButtonHTMLAttributes,
  ComponentType,
  InputHTMLAttributes,
} from "react";
export type SettingsConnection = Omit<
  AddonConnection,
  "capabilities" | "models"
> & {
  capabilities: Array<"chat" | "image" | "video">;
  models: string[];
  hasKey: boolean;
  keyPreview: string;
};
export type SettingsPatch = Pick<
  SettingsConnection,
  "connectionId" | "baseUrl"
> &
  Partial<
    Pick<
      SettingsConnection,
      "providerId" | "protocol" | "capabilities" | "models" | "enabled"
    >
  > & { apiKey?: string; clearApiKey?: boolean };
export interface FetchModelsResponse {
  total: number;
  models: Record<"chat" | "image" | "video", string[]>;
  raw: string[];
  failures: Array<{ connectionId: string; message: string }>;
}
export interface SettingsHost {
  Button: ComponentType<
    ButtonHTMLAttributes<HTMLButtonElement> & {
      variant?: "secondary" | "ghost" | "outline";
      size?: "icon-sm" | "sm";
    }
  >;
  Input: ComponentType<InputHTMLAttributes<HTMLInputElement>>;
  ModelsList: ComponentType<{
    models: string[];
    classify?: (model: string) => "chat" | "image" | "video";
  }>;
  ModelPicker: ComponentType<{
    models: FetchModelsResponse["models"];
    failures: FetchModelsResponse["failures"];
    existingModels: string[];
    connectionId?: string;
    saveToForm?: boolean;
    initialCategory?: "chat" | "image" | "video";
    onClose: () => void;
    onSave: (models: string[]) => Promise<void>;
  }>;
  fetchAvailableModels(
    token: string,
    options: { connectionId: string },
  ): Promise<FetchModelsResponse>;
  fetchModelsFromTemporaryConnection(
    token: string,
    params: {
      providerId: string;
      protocol: AddonConnection["protocol"];
      baseUrl: string;
      apiKey: string;
    },
  ): Promise<FetchModelsResponse>;
}
