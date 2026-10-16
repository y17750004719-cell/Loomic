import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";
import { CanvasServiceError } from "../features/canvas/canvas-service.js";
import { registerCanvasRoutes } from "./canvases.js";

describe("PUT /api/canvases/:canvasId", () => {
  it.each(["success", "storage failure", "invalid body"])(
    "handles %s without exposing internal diagnostics",
    async (scenario) => {
      const saveCanvasContent = vi.fn().mockResolvedValue({ version: 2 });
      if (scenario === "storage failure")
        saveCanvasContent.mockRejectedValue(
          new CanvasServiceError(
            "canvas_save_failed",
            "Unable to save canvas.",
            500,
          ),
        );
      const app = Fastify();
      await registerCanvasRoutes(app, {
        auth: {
          authenticate: async () => ({
            accessToken: "token",
            id: "user",
            email: "member@example.test",
            userMetadata: {},
          }),
        },
        canvasService: { getCanvas: vi.fn(), saveCanvasContent },
      });
      try {
        const response = await app.inject({
          method: "PUT",
          url: "/api/canvases/canvas-1",
          payload:
            scenario === "invalid body"
              ? { content: { elements: "bad" } }
              : { content: { elements: [], appState: {} } },
        });
        expect(response.statusCode).toBe(
          scenario === "success"
            ? 200
            : scenario === "invalid body"
              ? 400
              : 500,
        );
        if (scenario === "success")
          expect(response.json()).toEqual({ ok: true, version: 2 });
        if (scenario === "storage failure")
          expect(response.json()).toEqual({
            error: {
              code: "canvas_save_failed",
              message: "Unable to save canvas.",
            },
          });
        if (scenario === "invalid body")
          expect(saveCanvasContent).not.toHaveBeenCalled();
      } finally {
        await app.close();
      }
    },
  );
});
