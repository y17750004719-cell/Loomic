export type ProviderModelMetadata = {
  provider: string;
  providerId?: string;
  connectionId?: string;
  protocol?: string;
};

export function getProviderModelGroupKey(model: ProviderModelMetadata) {
  return [
    model.providerId ?? model.provider,
    model.connectionId ?? "",
    model.protocol ?? "",
  ].join("/");
}

export function getProviderModelGroupLabel(model: ProviderModelMetadata) {
  const provider = model.providerId ?? model.provider;
  return model.protocol
    ? `${provider} / ${model.protocol}`.toUpperCase()
    : provider.toUpperCase();
}

export function groupProviderModels<T extends ProviderModelMetadata>(
  models: readonly T[],
) {
  return models.reduce<Map<string, T[]>>((groups, model) => {
    const key = getProviderModelGroupKey(model);
    const group = groups.get(key);
    if (group) group.push(model);
    else groups.set(key, [model]);
    return groups;
  }, new Map());
}
