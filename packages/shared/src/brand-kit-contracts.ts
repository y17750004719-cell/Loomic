import { z } from "zod";

// Historical chat mentions still use these asset kinds.

export const brandKitAssetTypeSchema = z.enum([
  "color",
  "font",
  "logo",
  "image",
]);
export type BrandKitAssetType = z.infer<typeof brandKitAssetTypeSchema>;
