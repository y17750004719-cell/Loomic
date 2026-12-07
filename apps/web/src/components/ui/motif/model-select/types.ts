import type { ReactNode } from "react";
import type { ProviderLogoHint } from "../provider-logo";

export type ModelSelectOption = {
  id: string;
  name: string;
  description?: string | undefined;
  keywords?: readonly string[] | undefined;
  icon?: ReactNode;
  meta?: ReactNode;
  recommended?: boolean;
  disabled?: boolean;
};

export type ModelSelectGroup = {
  id: string;
  label: string;
  provider?: ProviderLogoHint;
  models: readonly ModelSelectOption[];
};
