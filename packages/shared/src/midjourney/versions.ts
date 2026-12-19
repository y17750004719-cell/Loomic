export const MJ_VERSIONS = {
  "v8.2": {
    label: "V 8.2",
    flag: "--v 8.2",
    modern: true,
    consistency: "oref",
    quality: ["0.5", "1", "2", "4"],
    iw: 3,
    sv: true,
  },
  "v8.1": {
    label: "V 8.1",
    flag: "--v 8.1",
    modern: true,
    consistency: "oref",
    quality: ["0.5", "1", "2", "4"],
    iw: 3,
    sv: true,
  },
  v8: {
    label: "V 8",
    flag: "--v 8",
    modern: true,
    consistency: "oref",
    quality: ["0.5", "1", "2", "4"],
    iw: 3,
    sv: true,
  },
  v7: {
    label: "V 7.0",
    flag: "--v 7.0",
    modern: true,
    consistency: "oref",
    quality: ["1", "2", "4"],
    iw: 3,
    sv: true,
  },
  "v6.1": {
    label: "V 6.1",
    flag: "--v 6.1",
    modern: false,
    consistency: "cref",
    quality: ["0.5", "1", "2"],
    iw: 3,
    sv: true,
  },
  "v6.0": {
    label: "V 6.0",
    flag: "--v 6.0",
    modern: false,
    consistency: "cref",
    quality: ["0.25", "0.5", "1"],
    iw: 3,
    sv: true,
  },
  "v5.2": {
    label: "V 5.2",
    flag: "--v 5.2",
    modern: false,
    consistency: undefined,
    quality: ["0.25", "0.5", "1"],
    iw: 2,
    sv: false,
  },
  niji7: {
    label: "Niji 7",
    flag: "--niji 7",
    modern: true,
    consistency: "oref",
    quality: ["1", "2", "4"],
    iw: 3,
    sv: true,
  },
  niji6: {
    label: "Niji 6",
    flag: "--niji 6",
    modern: false,
    consistency: "cref",
    quality: ["0.5", "1"],
    iw: 3,
    sv: true,
  },
  niji5: {
    label: "Niji 5",
    flag: "--niji 5",
    modern: false,
    consistency: undefined,
    quality: ["0.25", "0.5", "1"],
    iw: 2,
    sv: false,
  },
} as const;
export function mjVersion(
  version: keyof typeof MJ_VERSIONS | "custom",
  customVersion?: string,
) {
  if (version !== "custom")
    return {
      ...MJ_VERSIONS[version],
      botType: version.startsWith("niji") ? "NIJI_JOURNEY" : "MID_JOURNEY",
    };
  if (
    !customVersion ||
    !/^(?:(?:v|niji)\s+)?\d+(?:\.\d+)?$/i.test(customVersion)
  )
    throw new Error("自定义版本格式无效。");
  const niji = /^niji/i.test(customVersion);
  const number = customVersion.replace(/^(?:v|niji)\s+/i, "");
  const modern = Number.parseFloat(number) >= 7;
  return {
    ...(modern ? MJ_VERSIONS.v7 : MJ_VERSIONS["v6.1"]),
    flag: `--${niji ? "niji" : "v"} ${number}`,
    botType: niji ? "NIJI_JOURNEY" : "MID_JOURNEY",
    modern,
  };
}
