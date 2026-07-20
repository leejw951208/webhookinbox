import { describe, it, expect, afterAll } from "vitest";
import { prisma } from "../src/prisma.js";
import { sweepExpired } from "../src/expiry/sweeper.js";

afterAll(async () => { await prisma.$disconnect(); });

describe("sweepExpired", () => {
  it("deletes expired endpoints and their requests, keeps live ones", async () => {
    const expired = await prisma.endpoint.create({
      data: { token: "exp_" + Date.now(), expiresAt: new Date(Date.now() - 1000) },
    });
    await prisma.request.create({
      data: { endpointId: expired.id, method: "GET", path: "/", query: {}, headers: {} },
    });
    const live = await prisma.endpoint.create({
      data: { token: "live_" + Date.now(), expiresAt: new Date(Date.now() + 3600_000) },
    });

    const deleted = await sweepExpired();
    expect(deleted).toBeGreaterThanOrEqual(1);

    expect(await prisma.endpoint.findUnique({ where: { id: expired.id } })).toBeNull();
    expect(await prisma.request.count({ where: { endpointId: expired.id } })).toBe(0);
    expect(await prisma.endpoint.findUnique({ where: { id: live.id } })).not.toBeNull();

    await prisma.endpoint.delete({ where: { id: live.id } });
  });
});
