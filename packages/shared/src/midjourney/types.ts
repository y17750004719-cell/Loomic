import { z } from "zod";
export const midjourneyAuthModeSchema = z.enum(["bearer", "mj-api-secret"]);
export const midjourneySpeedModeSchema = z.enum([
  "default",
  "fast",
  "relax",
  "turbo",
]);
export const midjourneyConnectionConfigSchema = z
  .object({
    authMode: midjourneyAuthModeSchema.default("bearer"),
    defaultSpeedMode: midjourneySpeedModeSchema.default("default"),
  })
  .strict();
export type MidjourneyConnectionConfig = z.infer<
  typeof midjourneyConnectionConfigSchema
>;
