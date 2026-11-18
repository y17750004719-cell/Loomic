export class ZhenzhenVideoError extends Error {
  constructor(
    readonly provider: string,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ZhenzhenVideoError";
  }
}
