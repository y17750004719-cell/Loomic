"use client";

import { cn } from "@/lib/utils";
import { useState } from "react";
import { ProviderLogo, type ProviderLogoHint } from "./provider-logo";

export function ProviderModelLogo({
  model,
  className,
}: {
  model: ProviderLogoHint & {
    id: string;
    capabilityModel?: string | undefined;
    iconUrl?: string | undefined;
  };
  className?: string;
}) {
  const [brokenUrl, setBrokenUrl] = useState<string>();
  const url = model.iconUrl;
  if (url && url !== brokenUrl) {
    return (
      <img
        key={url}
        src={url}
        alt=""
        className={cn("size-3.5 shrink-0 rounded-sm object-contain", className)}
        onError={() => setBrokenUrl(url)}
      />
    );
  }
  return (
    <ProviderLogo
      provider={model.provider}
      providerId={model.providerId}
      protocol={model.protocol}
      model={model.capabilityModel ?? model.model ?? model.id}
      inferFromModel
      inferFromProtocol
      className={cn("size-3.5", className)}
    />
  );
}
