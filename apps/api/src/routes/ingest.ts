import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { getEndpointByToken } from "../repos/endpoint-repo.js";
import { saveRequest, type RequestDTO } from "../repos/request-repo.js";

function subPath(req: FastifyRequest, token: string): string {
  // req.url is like "/e/<token>/hook?x=1" — strip the "/e/<token>" prefix and the query.
  const path = req.url.split("?")[0] ?? "";
  const prefix = `/e/${token}`;
  const rest = path.slice(prefix.length);
  return rest === "" ? "/" : rest;
}

async function handle(app: FastifyInstance, req: FastifyRequest, reply: FastifyReply) {
  const token = (req.params as { token: string }).token;
  const endpoint = await getEndpointByToken(token);
  if (!endpoint || endpoint.expiresAt.getTime() <= Date.now()) {
    return reply.code(410).send({ error: "gone" });
  }

  const rawBody = typeof req.body === "string" ? req.body : null;
  const saved = await saveRequest({
    endpointId: endpoint.id,
    method: req.method,
    path: subPath(req, token),
    query: (req.query ?? {}) as Record<string, unknown>,
    headers: req.headers as Record<string, unknown>,
    body: rawBody,
    contentType: (req.headers["content-type"] as string) ?? null,
    sourceIp: req.ip ?? null,
  });

  // Task 8 will broadcast `saved` over SSE here. `broadcastRequest` is decorated
  // in Task 8; cast locally instead of a global module augmentation for now.
  const broadcast = (app as { broadcastRequest?: (token: string, dto: RequestDTO) => void })
    .broadcastRequest;
  broadcast?.(token, saved);

  return reply.code(200).send({ ok: true });
}

export async function ingestRoutes(app: FastifyInstance) {
  app.route({
    method: ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"],
    url: "/e/:token",
    handler: (req, reply) => handle(app, req, reply),
  });
  app.route({
    method: ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"],
    url: "/e/:token/*",
    handler: (req, reply) => handle(app, req, reply),
  });
}
