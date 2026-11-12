export class CanvasServiceError extends Error {
  readonly statusCode: number;
  readonly code:
    | "canvas_not_found"
    | "canvas_load_failed"
    | "canvas_save_failed"
    | "invalid_content"
    | "canvas_version_conflict";

  constructor(
    code:
      | "canvas_not_found"
      | "canvas_load_failed"
      | "canvas_save_failed"
      | "invalid_content"
      | "canvas_version_conflict",
    message: string,
    statusCode: number,
  ) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}
