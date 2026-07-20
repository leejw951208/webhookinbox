import type { FastifyInstance } from "fastify";
import rateLimit from "@fastify/rate-limit";
import { randomUUID } from "node:crypto";
import {
  createEndpoint,
  getEndpointByToken,
  getEndpointMeta,
  listEndpointsBySession,
} from "../repos/endpoint-repo.js";
import { listRequests } from "../repos/request-repo.js";

const COOKIE = "owner_session";

function ensureSession(req: any, reply: any): string {
  let sid = req.cookies?.[COOKIE];
  if (!sid) {
    sid = randomUUID();
    reply.setCookie(COOKIE, sid, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
  }
  return sid;
}

export async function endpointRoutes(app: FastifyInstance) {
  await app.register(async (scoped) => {
    await scoped.register(rateLimit, { max: 10, timeWindow: "1 minute" });
    scoped.post("/api/endpoints", async (req, reply) => {
      const sid = ensureSession(req, reply);
      const dto = await createEndpoint(sid);
      return reply.code(201).send(dto);
    });
  });

  app.get("/api/endpoints", async (req, reply) => {
    const sid = req.cookies?.[COOKIE];
    if (!sid) return reply.send([]);
    return reply.send(await listEndpointsBySession(sid));
  });

  app.get("/api/endpoints/:token", async (req, reply) => {
    const { token } = req.params as { token: string };
    const meta = await getEndpointMeta(token);
    if (!meta) return reply.code(410).send({ error: "gone" });
    return reply.send(meta);
  });

  app.get("/api/endpoints/:token/requests", async (req, reply) => {
    const { token } = req.params as { token: string };
    const endpoint = await getEndpointByToken(token);
    if (!endpoint || endpoint.expiresAt.getTime() <= Date.now()) {
      return reply.code(410).send({ error: "gone" });
    }
    return reply.send(await listRequests(endpoint.id));
  });
}
