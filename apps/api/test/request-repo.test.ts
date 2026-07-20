import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "../src/prisma.js";
import {
  saveRequest, truncateBody,
  MAX_BODY_BYTES, MAX_REQUESTS_PER_ENDPOINT,
} from "../src/repos/request-repo.js";

let endpointId: string;
beforeAll(async () => {
  const e = await prisma.endpoint.create({
    data: { token: "reqrepo_" + Date.now(), expiresAt: new Date(Date.now() + 3600_000) },
  });
  endpointId = e.id;
});
afterAll(async () => {
  await prisma.endpoint.delete({ where: { id: endpointId } });
  await prisma.$disconnect();
});

describe("truncateBody", () => {
  it("truncates oversized bodies and flags it", () => {
    const big = "x".repeat(MAX_BODY_BYTES + 10);
    const r = truncateBody(big);
    expect(r.truncated).toBe(true);
    expect(Buffer.byteLength(r.body!)).toBeLessThanOrEqual(MAX_BODY_BYTES);
  });
  it("keeps small bodies intact", () => {
    expect(truncateBody("hi")).toEqual({ body: "hi", truncated: false });
  });
  it("backs off to a UTF-8 character boundary when the cut lands mid-character", () => {
    const big = "a".repeat(MAX_BODY_BYTES - 1) + "\u{1F600}".repeat(10); // 😀 is 4 bytes
    const r = truncateBody(big);
    expect(r.truncated).toBe(true);
    expect(Buffer.byteLength(r.body!)).toBeLessThanOrEqual(MAX_BODY_BYTES);
  });
});

describe("saveRequest rollover", () => {
  it("keeps only the newest MAX_REQUESTS_PER_ENDPOINT rows", async () => {
    for (let i = 0; i < MAX_REQUESTS_PER_ENDPOINT + 5; i++) {
      await saveRequest({
        endpointId, method: "POST", path: "/", query: {}, headers: {},
        body: String(i), contentType: "text/plain", sourceIp: "127.0.0.1",
      });
    }
    const count = await prisma.request.count({ where: { endpointId } });
    expect(count).toBe(MAX_REQUESTS_PER_ENDPOINT);
  });
});
