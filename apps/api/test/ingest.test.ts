import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import { prisma } from "../src/prisma.js";

let app: FastifyInstance;
beforeAll(async () => { app = buildServer(); await app.ready(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

async function makeEndpoint(expiresAt: Date) {
  return prisma.endpoint.create({
    data: { token: "ing_" + Date.now() + Math.floor(Math.random() * 1e6), expiresAt },
  });
}

describe("ingest", () => {
  it("captures a POST with json body and returns 200", async () => {
    const e = await makeEndpoint(new Date(Date.now() + 3600_000));
    const res = await app.inject({
      method: "POST",
      url: `/e/${e.token}/hook?x=1`,
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ amount: 5000 }),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });

    const saved = await prisma.request.findFirst({ where: { endpointId: e.id } });
    expect(saved?.method).toBe("POST");
    expect(saved?.path).toBe("/hook");
    expect(saved?.body).toBe('{"amount":5000}');
    expect((saved?.query as any).x).toBe("1");
  });

  it("returns 410 for an unknown token", async () => {
    const res = await app.inject({ method: "GET", url: "/e/does-not-exist" });
    expect(res.statusCode).toBe(410);
  });

  it("returns 410 for an expired endpoint", async () => {
    const e = await makeEndpoint(new Date(Date.now() - 1000));
    const res = await app.inject({ method: "GET", url: `/e/${e.token}` });
    expect(res.statusCode).toBe(410);
  });
});
