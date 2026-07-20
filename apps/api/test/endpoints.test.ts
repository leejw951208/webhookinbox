import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import { prisma } from "../src/prisma.js";

let app: FastifyInstance;
beforeAll(async () => { app = buildServer(); await app.ready(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("POST /api/endpoints", () => {
  it("creates an endpoint with url and future expiry", async () => {
    const res = await app.inject({ method: "POST", url: "/api/endpoints" });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.token).toMatch(/^[0-9A-Za-z]{8,}$/);
    expect(body.url).toBe(`http://localhost:4000/e/${body.token}`);
    expect(new Date(body.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(res.headers["set-cookie"]).toBeDefined();
  });

  it("lists endpoints for the same session cookie", async () => {
    const created = await app.inject({ method: "POST", url: "/api/endpoints" });
    const cookie = created.headers["set-cookie"] as string;
    const list = await app.inject({
      method: "GET", url: "/api/endpoints", headers: { cookie },
    });
    expect(list.statusCode).toBe(200);
    const tokens = list.json().map((e: { token: string }) => e.token);
    expect(tokens).toContain(created.json().token);
  });
});
