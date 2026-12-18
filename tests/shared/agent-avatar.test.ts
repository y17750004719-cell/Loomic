import { describe, expect, it } from "vitest";

import {
  DEFAULT_AGENT_AVATAR_CONFIG,
  agentAvatarConfigSchema,
  isDefaultAgentAvatarConfig,
  normalizeAgentAvatarConfig,
} from "../../packages/shared/src/agent-avatar.js";
import { workspaceSettingsUpdateRequestSchema } from "../../packages/shared/src/http.js";

describe("agent avatar settings", () => {
  it("accepts the defaults and normalizes valid hexadecimal colors", () => {
    expect(agentAvatarConfigSchema.parse(DEFAULT_AGENT_AVATAR_CONFIG)).toEqual(
      DEFAULT_AGENT_AVATAR_CONFIG,
    );
    expect(
      agentAvatarConfigSchema.parse({
        ...DEFAULT_AGENT_AVATAR_CONFIG,
        color: " #abcdef ",
      }).color,
    ).toBe("#ABCDEF");
    expect(
      agentAvatarConfigSchema.parse({
        ...DEFAULT_AGENT_AVATAR_CONFIG,
        size: undefined,
      }),
    ).toEqual(DEFAULT_AGENT_AVATAR_CONFIG);
  });

  it("rejects malformed colors and falls back field by field", () => {
    expect(() =>
      agentAvatarConfigSchema.parse({
        ...DEFAULT_AGENT_AVATAR_CONFIG,
        color: "red",
      }),
    ).toThrow();
    expect(
      normalizeAgentAvatarConfig({ type: "future", shading: "flat" }),
    ).toEqual({
      ...DEFAULT_AGENT_AVATAR_CONFIG,
      shading: "flat",
    });
    expect(
      normalizeAgentAvatarConfig({ ...DEFAULT_AGENT_AVATAR_CONFIG, size: 200 }),
    ).toEqual(DEFAULT_AGENT_AVATAR_CONFIG);
    expect(
      normalizeAgentAvatarConfig({ type: "cat", shading: "flat" }).size,
    ).toBe(DEFAULT_AGENT_AVATAR_CONFIG.size);
  });

  it("recognizes defaults and accepts avatar-only partial updates", () => {
    expect(isDefaultAgentAvatarConfig(DEFAULT_AGENT_AVATAR_CONFIG)).toBe(true);
    expect(
      workspaceSettingsUpdateRequestSchema.parse({
        agentAvatar: DEFAULT_AGENT_AVATAR_CONFIG,
      }),
    ).toEqual({ agentAvatar: DEFAULT_AGENT_AVATAR_CONFIG });
    expect(() => workspaceSettingsUpdateRequestSchema.parse({})).toThrow();
  });
});
