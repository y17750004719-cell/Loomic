import type {
  BackendProtocol,
  EditResult,
  FileData,
  FileDownloadResponse,
  FileInfo,
  FileUploadResponse,
  GrepMatch,
  WriteResult,
} from "deepagents";

import { structuredLogger } from "../../utils/structured-logger.js";

const READ_ONLY_ERROR = "Agent read-only mode: file changes are disabled.";
const READ_ONLY_CODE = "readonly_mode";

type ReadOnlyError = {
  code: typeof READ_ONLY_CODE;
  message: typeof READ_ONLY_ERROR;
};

export class ReadOnlyBackend implements BackendProtocol {
  constructor(private readonly backend: BackendProtocol) {}

  lsInfo(path: string): Promise<FileInfo[]> {
    return Promise.resolve(this.backend.lsInfo(path));
  }

  read(path: string, offset?: number, limit?: number): Promise<string> {
    return Promise.resolve(this.backend.read(path, offset, limit));
  }

  readRaw(path: string): Promise<FileData> {
    return Promise.resolve(this.backend.readRaw(path));
  }

  grepRaw(
    pattern: string,
    path?: string | null,
    glob?: string | null,
  ): Promise<GrepMatch[] | string> {
    return Promise.resolve(this.backend.grepRaw(pattern, path, glob));
  }

  globInfo(pattern: string, path?: string): Promise<FileInfo[]> {
    return Promise.resolve(this.backend.globInfo(pattern, path));
  }

  async write(
    path: string,
    _content: string,
  ): Promise<WriteResult & ReadOnlyError> {
    structuredLogger.warn("agent_readonly_write_blocked", { path });
    return {
      error: READ_ONLY_ERROR,
      path,
      code: READ_ONLY_CODE,
      message: READ_ONLY_ERROR,
    };
  }

  async edit(
    path: string,
    _oldString: string,
    _newString: string,
    _replaceAll?: boolean,
  ): Promise<EditResult & ReadOnlyError> {
    structuredLogger.warn("agent_readonly_edit_blocked", { path });
    return {
      error: READ_ONLY_ERROR,
      path,
      code: READ_ONLY_CODE,
      message: READ_ONLY_ERROR,
    };
  }

  uploadFiles(
    files: Array<[string, Uint8Array]>,
  ): Promise<Array<FileUploadResponse & ReadOnlyError>> {
    structuredLogger.warn("agent_readonly_upload_blocked", {
      fileCount: files.length,
    });
    // DeepAgents requires its upload error enum; code identifies read-only refusals.
    return Promise.resolve(
      files.map(([path]) => ({
        path,
        error: "permission_denied",
        code: READ_ONLY_CODE,
        message: READ_ONLY_ERROR,
      })),
    );
  }

  downloadFiles(paths: string[]): Promise<FileDownloadResponse[]> {
    if (!this.backend.downloadFiles) {
      return Promise.resolve(
        paths.map((path) => ({ path, content: null, error: "file_not_found" })),
      );
    }
    return Promise.resolve(this.backend.downloadFiles(paths));
  }
}
