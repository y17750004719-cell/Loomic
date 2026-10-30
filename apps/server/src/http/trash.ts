import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { LocalClient } from "../database/repositories.js";
import type { RequestAuthenticator } from "../database/user.js";
import {
  DELETABLE_TABLES,
  DeletionError,
  createTrashService,
} from "../features/cleanup/trash-service.js";

export function registerTrashRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    getAdminClient: () => LocalClient;
  },
) {
  app.get("/api/trash", async (request, reply) => {
    if (!(await options.auth.authenticate(request)))
      return reply.code(401).send({
        error: { code: "unauthorized", message: "Authentication required." },
      });
    return { items: await createTrashService(options.getAdminClient()).list() };
  });

  app.post<{ Params: { table: string; id: string } }>(
    "/api/trash/:table/:id/restore",
    async (request, reply) => {
      if (!(await options.auth.authenticate(request)))
        return reply.code(401).send({
          error: {
            code: "unauthorized",
            message: "Authentication required.",
          },
        });
      try {
        const table = z.enum(DELETABLE_TABLES).parse(request.params.table);
        await createTrashService(options.getAdminClient()).restore(
          table,
          request.params.id,
        );
        return reply.code(204).send();
      } catch (error) {
        return sendError(error, reply);
      }
    },
  );

  for (const [url, table] of [
    ["/api/canvases/:id", "canvases"],
    ["/api/messages/:id", "chat_messages"],
  ] as const) {
    app.delete<{ Params: { id: string } }>(url, async (request, reply) => {
      if (!(await options.auth.authenticate(request)))
        return reply.code(401).send({
          error: {
            code: "unauthorized",
            message: "Authentication required.",
          },
        });
      try {
        const query = z
          .object({ permanent: z.enum(["true", "false"]).optional() })
          .parse(request.query);
        await createTrashService(options.getAdminClient()).delete(
          table,
          request.params.id,
          query.permanent === "true",
        );
        return reply.code(204).send();
      } catch (error) {
        return sendError(error, reply);
      }
    });
  }
}

function sendError(error: unknown, reply: import("fastify").FastifyReply) {
  const status =
    error instanceof z.ZodError
      ? 400
      : error instanceof DeletionError
        ? error.statusCode
        : 500;
  return reply.code(status).send({
    error: {
      code: "deletion_failed",
      message:
        error instanceof DeletionError
          ? error.message
          : "Unable to delete or restore local data.",
    },
  });
}
