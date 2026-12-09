export class SkillImportError extends Error {
  readonly code:
    | "manifest_not_found"
    | "manifest_parse_error"
    | "manifest_validation_error"
    | "github_fetch_error"
    | "tarball_extract_error"
    | "unsupported_source"
    | "import_timeout"
    | "import_budget_exceeded"
    | "import_interrupted";

  constructor(code: SkillImportError["code"], message: string) {
    super(message);
    this.name = "SkillImportError";
    this.code = code;
  }
}

export const SKILL_FILE_BYTES = 2 * 1024 * 1024;
export const SKILL_IMPORT_BYTES = 32 * 1024 * 1024;

export class SkillImportBudget {
  private readonly controller = new AbortController();
  readonly signal: AbortSignal = this.controller.signal;
  private requests = 0;
  private dirs = 0;
  private files = 0;
  private entries = 0;
  private downloaded = 0;

  async run<T>(work: () => Promise<T>) {
    const timer = setTimeout(
      () =>
        this.abort(
          new SkillImportError(
            "import_timeout",
            "Skill import exceeded 60 seconds.",
          ),
        ),
      60_000,
    );
    timer.unref();
    try {
      const result = await work();
      this.signal.throwIfAborted();
      return result;
    } catch (error) {
      throw this.signal.reason ?? error;
    } finally {
      clearTimeout(timer);
    }
  }

  exceed(resource: string): never {
    const error = new SkillImportError(
      "import_budget_exceeded",
      `Skill import exceeds the ${resource} limit.`,
    );
    this.abort(error);
    throw error;
  }

  entry(kind: string, size?: number) {
    if (++this.entries > 1_000) this.exceed("1,000 entries");
    if (kind === "dir" && ++this.dirs > 128) this.exceed("128 directories");
    if (kind === "file" && ++this.files > 500) this.exceed("500 files");
    if (size !== undefined && size > SKILL_FILE_BYTES)
      this.exceed("2 MiB per file");
  }

  async request(
    url: string,
    headers: Record<string, string>,
  ): Promise<Response> {
    this.signal.throwIfAborted();
    if (++this.requests > 640) this.exceed("640 requests");
    try {
      return await fetch(url, { headers, signal: this.signal });
    } catch {
      throw new SkillImportError(
        "import_interrupted",
        "Skill import request was interrupted.",
      );
    }
  }

  async *body(response: Response, limit: number): AsyncGenerator<Buffer> {
    const reader = response.body?.getReader();
    if (!reader) return;
    const cancel = () => {
      void reader.cancel().catch(() => {});
    };
    this.signal.addEventListener("abort", cancel, { once: true });
    let bytes = 0;
    let complete = false;
    try {
      this.signal.throwIfAborted();
      const declared = Number(response.headers.get("content-length"));
      if (declared > limit) this.exceed("response size");
      while (true) {
        const { done, value } = await reader.read();
        this.signal.throwIfAborted();
        if (done) {
          complete = true;
          return;
        }
        bytes += value.byteLength;
        this.downloaded += value.byteLength;
        if (bytes > limit) this.exceed("response size");
        if (this.downloaded > SKILL_IMPORT_BYTES)
          this.exceed("32 MiB downloaded");
        yield Buffer.from(value.buffer, value.byteOffset, value.byteLength);
      }
    } catch (error) {
      if (error instanceof SkillImportError) throw error;
      throw new SkillImportError(
        "import_interrupted",
        "Skill import download was interrupted.",
      );
    } finally {
      this.signal.removeEventListener("abort", cancel);
      if (!complete) cancel();
      reader.releaseLock();
    }
  }

  async text(response: Response) {
    const chunks = [];
    for await (const chunk of this.body(response, SKILL_FILE_BYTES))
      chunks.push(chunk);
    return Buffer.concat(chunks).toString("utf8");
  }

  abort(error: SkillImportError) {
    this.controller.abort(error);
  }
}
