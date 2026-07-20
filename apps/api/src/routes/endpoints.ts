import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import {
  createEndpoint,
  listEndpointsBySession,
} from "../repos/endpoint-repo.js";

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
  app.post("/api/endpoints", async (req, reply) => {
    const sid = ensureSession(req, reply);
    const dto = await createEndpoint(sid);
    return reply.code(201).send(dto);
  });

  app.get("/api/endpoints", async (req, reply) => {
    const sid = req.cookies?.[COOKIE];
    if (!sid) return reply.send([]);
    return reply.send(await listEndpointsBySession(sid));
  });
}
