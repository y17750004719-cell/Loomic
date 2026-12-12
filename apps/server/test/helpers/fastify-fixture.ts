import Fastify, { type FastifyInstance } from "fastify";

export function createFastifyFixture() {
  const apps: FastifyInstance[] = [];
  return {
    open() {
      const app = Fastify();
      apps.push(app);
      return app;
    },
    async close() {
      for (const app of apps.splice(0)) await app.close();
    },
  };
}
