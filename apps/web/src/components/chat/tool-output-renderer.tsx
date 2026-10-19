import { localMediaUrl } from "../../lib/local-media-url";
import { formatParamName, getToolConfig } from "./utils";

type BrandKitData = {
  kit_name?: string;
  design_guidance?: string;
  colors?: { name?: string; hex?: string; role?: string | null }[];
  fonts?: {
    name?: string;
    family?: string;
    weight?: string;
    role?: string | null;
  }[];
  logos?: { name?: string; url?: string; role?: string | null }[];
  images?: { name?: string; url?: string; role?: string | null }[];
};

export function ToolOutputRenderer({
  output,
  toolName,
}: { output: Record<string, unknown>; toolName: string }) {
  if (toolName === "get_brand_kit" && isBrandKitOutput(output)) {
    return <BrandKitOutput data={output} />;
  }

  const entries = Object.entries(output);
  if (
    entries.length > 0 &&
    entries.every(
      ([, value]) =>
        value == null || ["string", "number", "boolean"].includes(typeof value),
    )
  ) {
    return (
      <div>
        <div className="mb-2 text-xs font-medium text-muted-foreground">
          输出
        </div>
        <div className="space-y-2">
          {entries.map(([key, value]) => (
            <div key={key} className="rounded-lg bg-muted px-3 py-2">
              <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                {formatParamName(key)}
              </div>
              <div className="mt-0.5 whitespace-pre-wrap break-words text-sm text-foreground">
                {value == null ? "—" : String(value)}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-2 text-xs font-medium text-muted-foreground">输出</div>
      <div className="max-h-[360px] overflow-auto rounded-xl bg-muted px-4 py-3">
        <pre className="whitespace-pre-wrap break-all font-mono text-[12px] leading-5 text-muted-foreground">
          {JSON.stringify(output, null, 2)}
        </pre>
      </div>
    </div>
  );
}

function isBrandKitOutput(
  output: Record<string, unknown>,
): output is BrandKitData {
  return (
    "colors" in output ||
    "fonts" in output ||
    "logos" in output ||
    "kit_name" in output
  );
}

function BrandKitOutput({ data }: { data: BrandKitData }) {
  const colors = data.colors?.filter((color) => color.hex) ?? [];
  const fonts = data.fonts?.filter((font) => font.name) ?? [];
  const media = [...(data.logos ?? []), ...(data.images ?? [])].filter(
    (item) => item.url,
  );
  return (
    <div className="space-y-4">
      {data.kit_name && (
        <div>
          <div className="text-base font-semibold text-foreground">
            {data.kit_name}
          </div>
          {data.design_guidance && (
            <div className="mt-0.5 text-xs text-muted-foreground">
              {data.design_guidance}
            </div>
          )}
        </div>
      )}
      {colors.length > 0 && (
        <div>
          <div className="mb-2 text-xs font-medium text-muted-foreground">
            Color
          </div>
          <div className="flex flex-wrap gap-3">
            {colors.map((color) => (
              <div
                key={color.hex}
                className="flex flex-col items-center gap-1.5"
              >
                <div
                  className="h-16 w-16 rounded-xl border border-border shadow-sm"
                  style={{ backgroundColor: color.hex }}
                />
                <span className="text-[10px] font-medium text-muted-foreground">
                  {color.hex}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {fonts.length > 0 && (
        <div>
          <div className="mb-2 text-xs font-medium text-muted-foreground">
            Fonts
          </div>
          <div className="grid grid-cols-2 gap-2">
            {fonts.map((font) => (
              <div key={font.name} className="rounded-xl bg-muted px-3 py-3">
                <div className="mb-1 text-[10px] text-muted-foreground">
                  {font.name}
                </div>
                <div
                  className="text-sm text-foreground"
                  style={{ fontFamily: font.family }}
                >
                  ABCDEFGHIJKLM
                </div>
                <div
                  className="mt-0.5 text-xs text-foreground"
                  style={{ fontFamily: font.family }}
                >
                  abcdefghijklmnopqrstuvwxyz
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {media.length > 0 && (
        <div>
          <div className="mb-2 text-xs font-medium text-muted-foreground">
            Photography
          </div>
          <div className="grid grid-cols-2 gap-2">
            {media.map((item, index) => (
              <div
                key={`${item.name ?? index}-${item.url}`}
                className="overflow-hidden rounded-xl border border-border"
              >
                <img
                  src={localMediaUrl(item.url ?? "")}
                  alt={item.name ?? "Brand asset"}
                  className="h-auto w-full object-cover"
                  loading="lazy"
                />
                {item.name && (
                  <div className="truncate px-2 py-1.5 text-[10px] text-muted-foreground">
                    {item.name}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
