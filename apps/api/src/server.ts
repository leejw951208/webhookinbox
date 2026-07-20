import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import { config } from "./config.js";
import { endpointRoutes } from "./routes/endpoints.js";
import { ingestRoutes } from "./routes/ingest.js";

export function buildServer(): FastifyInstance {
  const app = Fastify({
    logger: false,
    bodyLimit: 1024 * 1024, // 1 MB hard cap at transport; we truncate to 256KB when storing
  });

  app.register(cookie);
  app.register(cors, { origin: config.webOrigin, credentials: true });

  // Capture the raw body as a string for ALL content types (ingest needs verbatim
  // payloads). Remove the built-in parsers first, otherwise Fastify's default JSON
  // parser still runs for application/json and we lose the raw string.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", { parseAs: "string" }, (_req, body, done) => {
    done(null, body);
  });

  app.get("/api/health", async () => ({ ok: true }));

  app.register(endpointRoutes);
  app.register(ingestRoutes);

  return app;
}
