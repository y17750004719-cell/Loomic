import { MJ_VERSIONS } from "./versions.js";

export const MIDJOURNEY_MODEL_ID = "midjourney" as const;

export type MidjourneyVersionId = keyof typeof MJ_VERSIONS | "custom";
type MidjourneyModelVersionId =
  | Exclude<keyof typeof MJ_VERSIONS, "v6.0">
  | "v6"
  | "custom";

const versions = [
  ...(Object.keys(MJ_VERSIONS) as (keyof typeof MJ_VERSIONS)[]),
  "custom" as const,
];

export function isMidjourneyModelId(
  model: unknown,
): model is
  | typeof MIDJOURNEY_MODEL_ID
  | `midjourney:${MidjourneyModelVersionId}` {
  return (
    model === MIDJOURNEY_MODEL_ID ||
    (typeof model === "string" && parseMidjourneyModelId(model) !== undefined)
  );
}

export function parseMidjourneyModelId(
  model: unknown,
): MidjourneyVersionId | undefined {
  if (typeof model !== "string" || !model.startsWith("midjourney:"))
    return undefined;
  return versions.find((version) => toMidjourneyModelId(version) === model);
}

export function toMidjourneyModelId(
  version: MidjourneyVersionId,
): `midjourney:${MidjourneyModelVersionId}` {
  return `midjourney:${version === "v6.0" ? "v6" : version}`;
}

export function midjourneyVersionOptions() {
  return versions.map((version) => ({
    id: toMidjourneyModelId(version),
    version,
    label:
      version === "custom"
        ? "自定义版本"
        : version.startsWith("niji")
          ? MJ_VERSIONS[version].label
          : `Midjourney ${MJ_VERSIONS[version].label.replace("V ", "V")}`,
    category: version.startsWith("niji") ? "Niji" : "Midjourney",
  }));
}
