import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import { prisma } from "../src/prisma.js";

let app: FastifyInstance;
beforeAll(async () => { app = buildServer(); await app.ready(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("requests read api", () => {
  it("returns endpoint meta and its captured requests newest-first", async () => {
    const create = await app.inject({ method: "POST", url: "/api/endpoints" });
    const token = create.json().token;

    await app.inject({ method: "POST", url: `/e/${token}`, payload: "first",
      headers: { "content-type": "text/plain" } });
    await app.inject({ method: "POST", url: `/e/${token}`, payload: "second",
      headers: { "content-type": "text/plain" } });

    const meta = await app.inject({ method: "GET", url: `/api/endpoints/${token}` });
    expect(meta.statusCode).toBe(200);
    expect(meta.json().token).toBe(token);

    const list = await app.inject({ method: "GET", url: `/api/endpoints/${token}/requests` });
    expect(list.statusCode).toBe(200);
    const bodies = list.json().map((r: { body: string }) => r.body);
    expect(bodies[0]).toBe("second"); // newest first
    expect(bodies).toContain("first");
  });

  it("410 for unknown token", async () => {
    const res = await app.inject({ method: "GET", url: "/api/endpoints/nope/requests" });
    expect(res.statusCode).toBe(410);
  });
});
