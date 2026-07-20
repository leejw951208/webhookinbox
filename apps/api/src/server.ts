import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import { config } from "./config.js";
import { endpointRoutes } from "./routes/endpoints.js";

export function buildServer(): FastifyInstance {
  const app = Fastify({
    logger: false,
    bodyLimit: 1024 * 1024, // 1 MB hard cap at transport; we truncate to 256KB when storing
  });

  app.register(cookie);
  app.register(cors, { origin: config.webOrigin, credentials: true });

  app.get("/api/health", async () => ({ ok: true }));

  app.register(endpointRoutes);

  return app;
}
