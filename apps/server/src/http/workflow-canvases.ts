import type { FastifyInstance, FastifyReply } from "fastify";

import {
  applicationErrorResponseSchema,
  canvasSaveResponseSchema,
  unauthenticatedErrorResponseSchema,
  workflowCanvasGetResponseSchema,
  workflowCanvasSaveRequestSchema,
} from "@loomic/shared";

import type { RequestAuthenticator } from "../database/user.js";
import { CanvasServiceError } from "../features/canvas/canvas-service-error.js";
import type { WorkflowCanvasService } from "../features/canvas/workflow-canvas-service.js";

export async function registerWorkflowCanvasRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    workflowCanvasService: WorkflowCanvasService;
  },
) {
  app.get<{
    Params: { canvasId: string };
    Querystring: { recoverJobs?: "true" | "false" };
  }>(
    "/api/workflow-canvases/:canvasId",
    {
      schema: {
        querystring: {
          type: "object",
          properties: {
            recoverJobs: { type: "string", enum: ["true", "false"] },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      try {
        const user = await options.auth.authenticate(request);
        if (!user) return sendUnauthorized(reply);
        const canvas = await options.workflowCanvasService.getCanvas(
          user,
          request.params.canvasId,
          request.query.recoverJobs === "true",
        );
        return reply
          .code(200)
          .send(workflowCanvasGetResponseSchema.parse({ canvas }));
      } catch (error) {
        return sendCanvasError(error, reply);
      }
    },
  );

  app.put<{ Params: { canvasId: string } }>(
    "/api/workflow-canvases/:canvasId",
    { bodyLimit: 50 * 1024 * 1024 },
    async (request, reply) => {
      try {
        const user = await options.auth.authenticate(request);
        if (!user) return sendUnauthorized(reply);
        const payload = workflowCanvasSaveRequestSchema.parse(request.body);
        const result = await options.workflowCanvasService.saveCanvasContent(
          user,
          request.params.canvasId,
          payload.content,
          payload.expectedVersion,
        );
        return reply.code(200).send(
          canvasSaveResponseSchema.parse({
            ok: true,
            version: result.version,
          }),
        );
      } catch (error) {
        return sendCanvasError(error, reply);
      }
    },
  );
}

function sendUnauthorized(reply: FastifyReply) {
  return reply.code(401).send(
    unauthenticatedErrorResponseSchema.parse({
      error: {
        code: "unauthorized",
        message: "Missing or invalid bearer token.",
      },
    }),
  );
}

function sendCanvasError(error: unknown, reply: FastifyReply) {
  if (error instanceof CanvasServiceError) {
    return reply.code(error.statusCode).send(
      applicationErrorResponseSchema.parse({
        error: { code: error.code, message: error.message },
      }),
    );
  }
  if (
    error instanceof Error &&
    error.name === "ZodError" &&
    "issues" in error
  ) {
    return reply.code(400).send({
      issues: error.issues,
      message: "Invalid workflow canvas request",
    });
  }
  return reply.code(500).send(
    applicationErrorResponseSchema.parse({
      error: {
        code: "application_error",
        message: "Internal server error.",
      },
    }),
  );
}
