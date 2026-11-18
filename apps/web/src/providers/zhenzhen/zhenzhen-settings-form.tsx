"use client";
import { ModelPicker } from "@/components/model-picker";
import { ModelsList } from "@/components/models-list";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  fetchAvailableModels,
  fetchModelsFromTemporaryConnection,
} from "@/lib/provider-settings-api";
import { ZhenzhenSettingsForm as Form } from "@loomic/addon-zhenzhen/web/settings-form";
import type { ComponentProps } from "react";
const host = {
  ModelPicker,
  ModelsList,
  Button,
  Input,
  fetchAvailableModels,
  fetchModelsFromTemporaryConnection,
};
export function ZhenzhenSettingsForm(
  props: Omit<ComponentProps<typeof Form>, "host">,
) {
  return <Form {...props} host={host} />;
}
