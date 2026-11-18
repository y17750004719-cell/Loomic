import { ZhenzhenVideoError } from "@loomic/addon-zhenzhen/server/errors";
import { ZhenzhenImageProvider as Adapter } from "@loomic/addon-zhenzhen/server/image-adapter";
import type { ImageGenerateParams } from "../../generation/types.js";
import { GenerationError } from "../../generation/utils.js";
export class ZhenzhenImageProvider extends Adapter {
  override validateParams(params: ImageGenerateParams) {
    try {
      super.validateParams(params);
    } catch (error) {
      throw map(error);
    }
  }
  override async createPrediction(params: ImageGenerateParams) {
    try {
      return await super.createPrediction(params);
    } catch (error) {
      throw map(error);
    }
  }
  override async getPrediction(id: string) {
    try {
      return await super.getPrediction(id);
    } catch (error) {
      throw map(error);
    }
  }
}
function map(error: unknown) {
  return error instanceof ZhenzhenVideoError
    ? new GenerationError(error.provider, error.code, error.message)
    : error;
}
