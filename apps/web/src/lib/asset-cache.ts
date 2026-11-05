/** Bound decoded strings and downloads; canceled consumers do not cancel other canvases. */
const MAX_BYTES = 64 * 1024 * 1024;
const cache = new Map<string, string>();
type Download = {
  promise: Promise<string>;
  controller: AbortController;
  users: number;
  complete: boolean;
};
const pending = new Map<string, Download>();
let bytes = 0;
let active = 0;
const waiting: (() => void)[] = [];
async function limited<T>(load: () => Promise<T>): Promise<T> {
  if (active >= 3) await new Promise<void>((resolve) => waiting.push(resolve));
  else active++;
  try {
    return await load();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}
export async function cachedAsset(
  url: string,
  load: (signal: AbortSignal) => Promise<string>,
  signal?: AbortSignal,
): Promise<string> {
  signal?.throwIfAborted();
  const hit = cache.get(url);
  if (hit) {
    cache.delete(url);
    cache.set(url, hit);
    return hit;
  }
  let entry = pending.get(url);
  if (!entry) {
    const controller = new AbortController();
    const download: Download = {
      controller,
      users: 0,
      complete: false,
      promise: Promise.resolve(""),
    };
    download.promise = limited(() => {
      controller.signal.throwIfAborted();
      return load(controller.signal);
    })
      .then((value) => {
        controller.signal.throwIfAborted();
        const size = value.length * 2;
        if (size <= MAX_BYTES) {
          while (bytes + size > MAX_BYTES && cache.size) {
            const key = cache.keys().next().value;
            if (!key) break;
            bytes -= (cache.get(key) ?? "").length * 2;
            cache.delete(key);
          }
          cache.set(url, value);
          bytes += size;
        }
        return value;
      })
      .finally(() => {
        download.complete = true;
        if (pending.get(url) === download) pending.delete(url);
      });
    pending.set(url, download);
    entry = download;
  }
  const current = entry;
  current.users++;
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = () => {
      if (done) return false;
      done = true;
      signal?.removeEventListener("abort", abort);
      current.users--;
      if (current.users === 0 && !current.complete) {
        if (pending.get(url) === current) pending.delete(url);
        current.controller.abort();
      }
      return true;
    };
    const abort = () => {
      if (finish())
        reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", abort, { once: true });
    current.promise.then(
      (value) => {
        if (finish()) resolve(value);
      },
      (error) => {
        if (finish()) reject(error);
      },
    );
    if (signal?.aborted) abort();
  });
}
export async function loadAssets<T>(
  items: readonly T[],
  load: (item: T) => Promise<void>,
) {
  let index = 0;
  await Promise.all(
    Array.from({ length: Math.min(3, items.length) }, async () => {
      while (index < items.length) {
        const item = items[index++];
        if (item !== undefined) await load(item);
      }
    }),
  );
}
