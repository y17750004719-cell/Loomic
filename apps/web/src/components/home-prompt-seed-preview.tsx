import type { HomeExampleSelection } from "@/lib/home-example-seeds";

export function HomePromptSeedPreview({
  selectedSeed,
  onClear,
}: {
  selectedSeed: HomeExampleSelection;
  onClear: (() => void) | undefined;
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-border/80 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="inline-flex items-center rounded-full border border-border bg-background px-2 py-1 text-[11px] font-medium text-muted-foreground">
            {selectedSeed.categoryLabel}
          </div>
          <p className="mt-2 text-sm font-medium text-foreground">
            {selectedSeed.title}
          </p>
        </div>
        {onClear ? (
          <button
            type="button"
            onClick={onClear}
            className="shrink-0 rounded-full border border-border bg-background px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
          >
            清除
          </button>
        ) : null}
      </div>
      <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
        {selectedSeed.inputMentions
          .filter((mention) => mention.type === "image")
          .map((mention) => (
            <div
              key={`${selectedSeed.title}-${mention.imgSrc}`}
              className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-border bg-background"
            >
              <img
                src={mention.imgSrc}
                alt={mention.name}
                className="h-full w-full object-cover"
              />
            </div>
          ))}
      </div>
    </div>
  );
}
