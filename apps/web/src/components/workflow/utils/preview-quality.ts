type Dimensions = { width: number; height: number };
export type PreviewQuality = 256 | 768 | 2048;

export function previewQuality(
  box: Dimensions,
  dpr: number,
  image?: Dimensions,
  originalLongEdge = Number.POSITIVE_INFINITY,
): PreviewQuality {
  const displayed = image
    ? Math.max(image.width, image.height) *
      Math.min(box.width / image.width, box.height / image.height)
    : Math.max(box.width, box.height);
  const need = Math.min(displayed * dpr, originalLongEdge);
  if (need <= 256) return 256;
  if (need <= 768) return 768;
  return 2048;
}

type PreviewEntry = { refresh(): void; cancel(): void };
export function createPreviewQualityController() {
  const entries = new Set<PreviewEntry>();
  let moving = false;
  let scheduled = false;
  const refresh = () => {
    if (scheduled || moving) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (!moving) for (const entry of entries) entry.refresh();
    });
  };
  return {
    get moving() {
      return moving;
    },
    subscribe(entry: PreviewEntry) {
      entries.add(entry);
      return () => {
        entries.delete(entry);
      };
    },
    start() {
      if (moving) return;
      moving = true;
      for (const entry of entries) entry.cancel();
    },
    settle() {
      moving = false;
      refresh();
    },
  };
}

type Upgrade = { distance: number; run(): Promise<void> };
const queue = new Set<Upgrade>();
let active = 0;
function pump() {
  while (active < 2 && queue.size) {
    const next = [...queue].sort((a, b) => a.distance - b.distance)[0];
    if (!next) return;
    queue.delete(next);
    active++;
    void next.run().finally(() => {
      active--;
      pump();
    });
  }
}

export function queuePreviewUpgrade(upgrade: Upgrade) {
  queue.add(upgrade);
  if (queue.size === 1) queueMicrotask(pump);
  return () => {
    queue.delete(upgrade);
  };
}
