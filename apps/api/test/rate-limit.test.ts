import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import { prisma } from "../src/prisma.js";

let app: FastifyInstance;
beforeAll(async () => { app = buildServer(); await app.ready(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("rate limit on endpoint creation", () => {
  it("429s after the per-minute cap", async () => {
    let sawLimit = false;
    for (let i = 0; i < 15; i++) {
      const res = await app.inject({
        method: "POST", url: "/api/endpoints",
        headers: { "x-forwarded-for": "9.9.9.9" },
      });
      if (res.statusCode === 429) { sawLimit = true; break; }
    }
    expect(sawLimit).toBe(true);
  });
});
