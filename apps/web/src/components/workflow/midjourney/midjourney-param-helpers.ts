import { type MjParams, mjParamsSchema, mjVersion } from "@loomic/shared";

export function countActiveMidjourneyAdvancedParams(params: MjParams) {
  const version = mjVersion(params.version, params.customVersion ?? "7");
  return [
    params.stylize !== undefined && params.stylize !== 100,
    params.chaos !== undefined && params.chaos !== 0,
    params.weird !== undefined && params.weird !== 0,
    params.exp !== undefined,
    params.raw === false,
    params.tile === true,
    params.personalize === true,
    params.quality !== undefined &&
      version.quality.some((quality) => quality === params.quality),
    params.seed !== undefined,
    params.stop !== undefined,
    Boolean(params.no),
    Boolean(params.customArgs),
    Boolean(params.personalizeCode),
    params.srefItems.length > 0,
    params.consistencyRefs.length > 0,
    (params.iw ?? 1) !== 1,
    params.sw !== undefined && params.sw !== 0,
    params.sv !== undefined,
    params.consistencyWeight !== undefined,
  ].filter(Boolean).length;
}

export function countSecondaryMidjourneyAdvancedParams(params: MjParams) {
  return [
    params.consistencyRefs.length,
    params.consistencyWeight !== undefined,
    (params.iw ?? 1) !== 1,
    (params.sw ?? 0) !== 0,
    params.sv !== undefined,
    params.exp !== undefined,
    params.stop !== undefined,
    params.seed !== undefined,
    !!params.no,
    !!params.customArgs,
  ].filter(Boolean).length;
}

export function resetMidjourneyAdvancedParams(params: MjParams) {
  const defaults = mjParamsSchema.parse({
    version: params.version,
    ...(params.customVersion ? { customVersion: params.customVersion } : {}),
    ...(params.connectionId ? { connectionId: params.connectionId } : {}),
    aspectRatio: params.aspectRatio,
    speedMode: params.speedMode,
  });
  return {
    ...defaults,
    imageRefs: params.imageRefs,
    quality: params.quality,
    stylize: undefined,
    chaos: undefined,
    weird: undefined,
    exp: undefined,
    tile: undefined,
    personalize: undefined,
    personalizeCode: undefined,
    seed: undefined,
    stop: undefined,
    no: undefined,
    customArgs: undefined,
    iw: undefined,
    sw: undefined,
    sv: undefined,
    consistencyWeight: undefined,
  };
}

export function applyMidjourneyVersionPatch(
  params: MjParams,
  version: MjParams["version"],
  customVersion = params.customVersion,
) {
  return mjParamsSchema.parse({ ...params, version, customVersion });
}

export function midjourneySubmissionParams(params: MjParams): MjParams {
  const version = mjVersion(params.version, params.customVersion);
  return {
    ...params,
    quality: version.quality.some((choice) => choice === params.quality)
      ? params.quality
      : undefined,
    exp: version.modern ? params.exp : undefined,
    sv: version.sv ? params.sv : undefined,
    iw: params.iw === undefined ? undefined : Math.min(params.iw, version.iw),
    consistencyRefs: version.consistency ? params.consistencyRefs : [],
    consistencyWeight:
      version.consistency && params.consistencyWeight !== undefined
        ? Math.min(
            params.consistencyWeight,
            version.consistency === "oref" ? 1000 : 100,
          )
        : undefined,
  };
}
