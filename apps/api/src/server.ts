import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import { config } from "./config.js";
import { endpointRoutes } from "./routes/endpoints.js";
import { ingestRoutes } from "./routes/ingest.js";
import { Hub } from "./realtime/hub.js";
import type { RequestDTO } from "./repos/request-repo.js";
import { getEndpointByToken } from "./repos/endpoint-repo.js";

declare module "fastify" {
  interface FastifyInstance {
    hub: Hub;
    broadcastRequest(token: string, dto: RequestDTO): void;
  }
}

export function buildServer(): FastifyInstance {
  const app = Fastify({
    logger: false,
    trustProxy: true,
    bodyLimit: 1024 * 1024, // 1 MB hard cap at transport; we truncate to 256KB when storing
  });

  app.register(cookie);
  app.register(cors, { origin: config.webOrigin, credentials: true });

  const hub = new Hub();
  app.decorate("hub", hub);
  app.decorate("broadcastRequest", (token: string, dto: RequestDTO) => hub.publish(token, dto));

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

  app.get("/api/endpoints/:token/stream", async (req, reply) => {
    const { token } = req.params as { token: string };
    const endpoint = await getEndpointByToken(token);
    if (!endpoint || endpoint.expiresAt.getTime() <= Date.now()) {
      return reply.code(410).send({ error: "gone" });
    }

    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": config.webOrigin,
      "Access-Control-Allow-Credentials": "true",
    });
    reply.raw.write(": connected\n\n");

    const unsubscribe = app.hub.subscribe(token, (dto) => {
      reply.raw.write(`data: ${JSON.stringify(dto)}\n\n`);
    });
    const ping = setInterval(() => reply.raw.write(": ping\n\n"), 25000);

    req.raw.on("close", () => {
      clearInterval(ping);
      unsubscribe();
    });
    return reply; // keep connection open
  });

  return app;
}
