import { lstat, readdir, realpath, stat } from "node:fs/promises";
import {
  isAbsolute,
  join,
  matchesGlob,
  relative,
  resolve,
  sep,
} from "node:path";
import { type FileInfo, FilesystemBackend, type GrepMatch } from "deepagents";

/** Keep all read paths inside the configured root, including search results. */
export class ReadOnlyFilesystem extends FilesystemBackend {
  constructor(rootDir: string) {
    super({ rootDir, virtualMode: true });
  }

  private async checkPath(path: string): Promise<string> {
    if (path.includes("\0") || path.split(/[\\/]/).includes("..")) {
      throw new Error("Access denied: path traversal is not allowed.");
    }
    const root = await realpath(this.cwd);
    const fullPath = resolve(root, path.replace(/^\/+/, ""));
    const inside = relative(root, fullPath);
    if (
      inside === ".." ||
      inside.startsWith(`..${sep}`) ||
      isAbsolute(inside)
    ) {
      throw new Error("Access denied: path is outside the project root.");
    }
    let current = root;
    for (const part of inside.split(sep).filter(Boolean)) {
      current = join(current, part);
      if ((await lstat(current)).isSymbolicLink()) {
        throw new Error("Access denied: symbolic links are not allowed.");
      }
    }
    return fullPath;
  }

  override async read(path: string, offset?: number, limit?: number) {
    try {
      await this.checkPath(path);
      return super.read(path, offset, limit);
    } catch {
      return "Error: file is unavailable or outside the project root.";
    }
  }

  override async readRaw(path: string) {
    await this.checkPath(path);
    return super.readRaw(path);
  }

  override async lsInfo(path: string): Promise<FileInfo[]> {
    try {
      const fullPath = await this.checkPath(path);
      const entries = await readdir(fullPath, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isFile() || entry.isDirectory())
        .map((entry) => ({
          path: `${path.replace(/\/$/, "")}/${entry.name}${entry.isDirectory() ? "/" : ""}`,
          is_dir: entry.isDirectory(),
        }));
    } catch {
      return [];
    }
  }

  override async globInfo(pattern: string, path = "/"): Promise<FileInfo[]> {
    if (pattern.split(/[\\/]/).includes("..")) return [];
    const results: FileInfo[] = [];
    const walk = async (directory: string) => {
      for (const entry of await this.lsInfo(directory)) {
        if (entry.is_dir) await walk(entry.path);
        else if (
          matchesGlob(relative(path, entry.path), pattern.replace(/^\/+/, ""))
        ) {
          results.push(entry);
        }
      }
    };
    await walk(path);
    return results;
  }

  override async grepRaw(
    pattern: string,
    path = "/",
    glob?: string | null,
  ): Promise<GrepMatch[]> {
    let files: FileInfo[];
    try {
      const info = await stat(await this.checkPath(path));
      const pattern =
        glob && !glob.includes("/") ? `**/${glob}` : (glob ?? "**/*");
      files = info.isFile() ? [{ path }] : await this.globInfo(pattern, path);
    } catch {
      return [];
    }
    const matches: GrepMatch[] = [];
    for (const file of files) {
      try {
        if (
          (await stat(await this.checkPath(file.path))).size >
          10 * 1024 * 1024
        )
          continue;
        const data = await this.readRaw(file.path);
        for (const [index, text] of data.content.entries()) {
          if (text.includes(pattern))
            matches.push({ path: file.path, line: index + 1, text });
        }
      } catch {
        // A file may disappear or become inaccessible during a search.
      }
    }
    return matches;
  }

  override async downloadFiles(paths: string[]) {
    return Promise.all(
      paths.map(async (path) => {
        try {
          await this.checkPath(path);
          return (
            (await super.downloadFiles([path]))[0] ?? {
              path,
              content: null,
              error: "file_not_found" as const,
            }
          );
        } catch {
          return { path, content: null, error: "permission_denied" as const };
        }
      }),
    );
  }
}
