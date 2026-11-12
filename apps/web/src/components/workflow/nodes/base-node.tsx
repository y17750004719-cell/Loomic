export function NodeFrame({
  children,
  selected,
  tone,
  wide,
}: {
  children: React.ReactNode;
  selected?: boolean;
  tone: "green" | "red";
  wide?: boolean;
}) {
  return (
    <div
      className={`workflow-node ${wide ? "w-[450px]" : "w-[280px]"} overflow-visible rounded-xl border bg-card text-card-foreground shadow-card ${
        selected
          ? "border-foreground ring-1 ring-foreground/20"
          : "border-border"
      } ${tone === "red" ? "border-destructive" : ""}`}
    >
      {children}
    </div>
  );
}

export function NodeHeading({
  icon,
  title,
}: {
  icon: React.ReactNode;
  title: string;
}) {
  return (
    <div className="flex h-10 items-center gap-2 border-b border-border px-3">
      <span className="text-muted-foreground">{icon}</span>
      <span className="text-xs font-semibold text-foreground">{title}</span>
    </div>
  );
}
