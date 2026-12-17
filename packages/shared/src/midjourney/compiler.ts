import { type MjParams, mjParamsSchema } from "./schema.js";
import { mjVersion } from "./versions.js";
const managed = new Set([
  "v",
  "version",
  "niji",
  "ar",
  "aspect",
  "raw",
  "style",
  "q",
  "quality",
  "s",
  "stylize",
  "c",
  "chaos",
  "w",
  "weird",
  "p",
  "personalize",
  "tile",
  "seed",
  "stop",
  "no",
  "exp",
  "iw",
  "sref",
  "sw",
  "sv",
  "oref",
  "ow",
  "cref",
  "cw",
  "fast",
  "relax",
  "turbo",
]);
export function hasMidjourneyControlCharacters(value: string) {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Reject protocol control characters at the trust boundary.
  return /[\x00-\x1f\x7f]/.test(value);
}
export function compileMidjourneyPrompt(input: {
  prompt: string;
  params: MjParams;
  resolvedAssetUrls?: Record<string, string>;
  hasImagePrompts?: boolean;
  allowOrigin?: string;
}) {
  const p = mjParamsSchema.parse(input.params);
  const version = mjVersion(p.version, p.customVersion);
  if (!input.prompt.trim()) throw new Error("提示词不能为空。");
  if (
    [input.prompt, p.customVersion, p.personalizeCode, p.no, p.customArgs].some(
      (value) =>
        typeof value === "string" && hasMidjourneyControlCharacters(value),
    )
  )
    throw new Error("提示词或参数包含控制字符。");
  // Structured parameters own these flags, including aliases, so the server has one authoritative interpretation.
  if (
    [...input.prompt.matchAll(/--([a-z][\w-]*)/gi)].some((m) =>
      managed.has(m[1]?.toLowerCase() ?? ""),
    )
  )
    throw new Error("提示词旗标与结构化参数冲突，请使用参数控件。");
  if (p.quality && !(version.quality as readonly string[]).includes(p.quality))
    throw new Error("当前版本不支持此质量档位。");
  if (p.exp !== undefined && !version.modern)
    throw new Error("当前版本不支持 --exp。");
  if (p.sv !== undefined && !version.sv)
    throw new Error("当前版本不支持 --sv。");
  if (p.iw !== undefined && p.iw > version.iw)
    throw new Error("垫图权重超出版本上限。");
  if (p.consistencyRefs.length && !version.consistency)
    throw new Error("当前版本不支持一致性参考。");
  if (
    p.consistencyWeight !== undefined &&
    p.consistencyWeight > (version.consistency === "oref" ? 1000 : 100)
  )
    throw new Error("一致性权重超出版本上限。");
  const url = (value: string) => {
    const match = /^(https?):\/\/([^/?#]+)(?:[/?#]|$)/i.exec(value);
    const origin = match ? `${match[1]}://${match[2]}` : "";
    const loopback =
      /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(origin);
    if (
      !match ||
      match[2]?.includes("@") ||
      /[\s<>"'`]/.test(value) ||
      (match[1] !== "https" && !(input.allowOrigin === origin && loopback))
    )
      throw new Error("参考图必须使用安全 HTTPS 地址。");
    return value;
  };
  const ref = (item: { kind: string; value: string }) => {
    if (item.kind === "random") return "random";
    if (item.kind === "code") {
      if (!/^\d{1,20}$/.test(item.value)) throw new Error("风格码必须为数字。");
      return item.value;
    }
    return url(
      item.kind === "asset"
        ? (input.resolvedAssetUrls?.[item.value] ?? "")
        : item.value,
    );
  };
  const parts = [input.prompt.trim(), version.flag, `--ar ${p.aspectRatio}`];
  const flag = (name: string, value: string | number | undefined) => {
    if (value !== undefined) parts.push(`--${name} ${value}`);
  };
  if (p.raw) parts.push(version.modern ? "--raw" : "--style raw");
  flag("s", p.stylize);
  flag("c", p.chaos);
  flag("w", p.weird);
  flag("q", p.quality);
  flag("seed", p.seed);
  flag("stop", p.stop);
  flag("exp", p.exp);
  if (p.tile) parts.push("--tile");
  if (p.personalize)
    parts.push(p.personalizeCode ? `--p ${p.personalizeCode}` : "--p");
  if (p.no) {
    if (p.no.includes("--") || hasMidjourneyControlCharacters(p.no))
      throw new Error("排除项不能包含旗标或控制字符。");
    flag("no", p.no.trim());
  }
  if (input.hasImagePrompts || p.imageRefs.length) flag("iw", p.iw);
  if (p.srefItems.length) {
    flag(
      "sref",
      p.srefItems
        .map(
          (item) =>
            `${ref(item)}${item.weight === undefined ? "" : `::${item.weight}`}`,
        )
        .join(" "),
    );
    flag("sw", p.sw);
    flag("sv", p.sv);
  }
  if (p.consistencyRefs.length) {
    flag(version.consistency ?? "oref", p.consistencyRefs.map(ref).join(" "));
    flag(version.consistency === "oref" ? "ow" : "cw", p.consistencyWeight);
  }
  if (p.customArgs?.trim()) {
    if (
      hasMidjourneyControlCharacters(p.customArgs) ||
      /https?:|[<>"'`\\]/i.test(p.customArgs)
    )
      throw new Error("自定义参数包含不安全内容。");
    const tokens = p.customArgs.trim().split(/\s+/);
    // Only independent, documented flags can be extended without overriding managed settings.
    for (const token of tokens) {
      if (token === "--draft" && version.modern) parts.push(token);
      else throw new Error("自定义参数不在允许列表中或与结构化参数冲突。");
    }
  }
  return {
    compiledPrompt: parts.join(" "),
    botType: version.botType,
    warnings: [] as string[],
  };
}
