import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { providerAddons } from "../addons/registry.js";
import type { RuntimeProviderConfigStore } from "../config/runtime-provider-config.js";
import type { RequestAuthenticator } from "../database/user.js";
import { requireAuth } from "./route-helpers.js";

const updateSchema = z.object({ enabled: z.boolean() }).strict();

const unauthorizedBody = { message: "Authentication required." };

export async function registerAddonRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    store: RuntimeProviderConfigStore;
    onChange: () => void;
  },
) {
  function listAddons() {
    return providerAddons.map(({ manifest }) => ({
      ...manifest,
      enabled: options.store.isAddonEnabled(manifest.id),
    }));
  }

  app.get("/api/addons", async (request, reply) => {
    if (!(await requireAuth(options.auth, request, reply, unauthorizedBody)))
      return reply;
    return { addons: listAddons() };
  });

  app.patch<{ Params: { id: string } }>(
    "/api/addons/:id",
    async (request, reply) => {
      if (!(await requireAuth(options.auth, request, reply, unauthorizedBody)))
        return reply;
      if (
        !providerAddons.some(
          ({ manifest }) => manifest.id === request.params.id,
        )
      )
        return reply.code(404).send({ message: "Plugin not found." });
      const parsed = updateSchema.safeParse(request.body);
      if (!parsed.success)
        return reply.code(400).send({ message: "Enabled must be a boolean." });
      try {
        await options.store.setAddonEnabled(
          request.params.id,
          parsed.data.enabled,
        );
        options.onChange();
        return { addons: listAddons() };
      } catch (error) {
        app.log.error({ err: error }, "Failed to save plugin settings");
        return reply
          .code(500)
          .send({ message: "Failed to save plugin settings." });
      }
    },
  );
}
