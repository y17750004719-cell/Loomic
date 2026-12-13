import { z } from "zod";

export const AGENT_AVATAR_TYPES = [
  "clover",
  "flower",
  "triangle",
  "square",
  "blob",
  "ghost",
  "circle",
  "drop",
  "star",
  "droid",
  "mech",
  "alien",
  "hexagon",
  "cat",
  "cloud",
  "pill",
  "pebble",
  "puddle",
] as const;

export const AGENT_AVATAR_SHADINGS = [
  "fabric",
  "plastic",
  "crisp",
  "smooth",
  "flat",
] as const;
export const AGENT_AVATAR_FACES = ["eyes", "mouth"] as const;
export const AGENT_AVATAR_HATS = [
  "none",
  "beret",
  "beanie",
  "party",
  "crown",
] as const;
export const AGENT_AVATAR_GLASSES = [
  "none",
  "round",
  "square",
  "shades",
] as const;
export const AGENT_AVATAR_MIN_SIZE = 44;
export const AGENT_AVATAR_MAX_SIZE = 96;
export const AGENT_AVATAR_DEFAULT_SIZE = 56;

export const agentAvatarTypeSchema = z.enum(AGENT_AVATAR_TYPES);
export const agentAvatarShadingSchema = z.enum(AGENT_AVATAR_SHADINGS);
export const agentAvatarFaceSchema = z.enum(AGENT_AVATAR_FACES);
export const agentAvatarHatSchema = z.enum(AGENT_AVATAR_HATS);
export const agentAvatarGlassesSchema = z.enum(AGENT_AVATAR_GLASSES);
export const agentAvatarColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Color must be a 6-digit hex code like #F4F2FA")
  .transform((hex) => hex.toUpperCase());

export const agentAvatarConfigSchema = z
  .object({
    type: agentAvatarTypeSchema,
    shading: agentAvatarShadingSchema,
    color: agentAvatarColorSchema.nullable(),
    face: agentAvatarFaceSchema,
    hat: agentAvatarHatSchema,
    glasses: agentAvatarGlassesSchema,
    size: z
      .number()
      .int()
      .min(AGENT_AVATAR_MIN_SIZE)
      .max(AGENT_AVATAR_MAX_SIZE)
      .default(AGENT_AVATAR_DEFAULT_SIZE),
  })
  .strict();

export type AgentAvatarType = z.infer<typeof agentAvatarTypeSchema>;
export type AgentAvatarShading = z.infer<typeof agentAvatarShadingSchema>;
export type AgentAvatarFace = z.infer<typeof agentAvatarFaceSchema>;
export type AgentAvatarHat = z.infer<typeof agentAvatarHatSchema>;
export type AgentAvatarGlasses = z.infer<typeof agentAvatarGlassesSchema>;
export type AgentAvatarConfig = z.infer<typeof agentAvatarConfigSchema>;

export const DEFAULT_AGENT_AVATAR_CONFIG: AgentAvatarConfig = {
  type: "ghost",
  shading: "fabric",
  color: null,
  face: "eyes",
  hat: "none",
  glasses: "none",
  size: AGENT_AVATAR_DEFAULT_SIZE,
};

export function normalizeAgentAvatarConfig(raw: unknown): AgentAvatarConfig {
  const input =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const colorInput = input.color === "" ? null : input.color;
  const parsed = {
    type: agentAvatarTypeSchema.safeParse(input.type),
    shading: agentAvatarShadingSchema.safeParse(input.shading),
    color:
      colorInput === null || colorInput === undefined
        ? { success: true as const, data: null }
        : agentAvatarColorSchema.safeParse(colorInput),
    face: agentAvatarFaceSchema.safeParse(input.face),
    hat: agentAvatarHatSchema.safeParse(input.hat),
    glasses: agentAvatarGlassesSchema.safeParse(input.glasses),
    size: z
      .number()
      .int()
      .min(AGENT_AVATAR_MIN_SIZE)
      .max(AGENT_AVATAR_MAX_SIZE)
      .safeParse(input.size),
  };
  return {
    type: parsed.type.success
      ? parsed.type.data
      : DEFAULT_AGENT_AVATAR_CONFIG.type,
    shading: parsed.shading.success
      ? parsed.shading.data
      : DEFAULT_AGENT_AVATAR_CONFIG.shading,
    color: parsed.color.success
      ? parsed.color.data
      : DEFAULT_AGENT_AVATAR_CONFIG.color,
    face: parsed.face.success
      ? parsed.face.data
      : DEFAULT_AGENT_AVATAR_CONFIG.face,
    hat: parsed.hat.success ? parsed.hat.data : DEFAULT_AGENT_AVATAR_CONFIG.hat,
    glasses: parsed.glasses.success
      ? parsed.glasses.data
      : DEFAULT_AGENT_AVATAR_CONFIG.glasses,
    size: parsed.size.success
      ? parsed.size.data
      : DEFAULT_AGENT_AVATAR_CONFIG.size,
  };
}

export function isDefaultAgentAvatarConfig(config: AgentAvatarConfig): boolean {
  return Object.keys(DEFAULT_AGENT_AVATAR_CONFIG).every(
    (key) =>
      config[key as keyof AgentAvatarConfig] ===
      DEFAULT_AGENT_AVATAR_CONFIG[key as keyof AgentAvatarConfig],
  );
}
