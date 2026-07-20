import { describe, it, expect } from "vitest";
import { Hub } from "../src/realtime/hub.js";
import { buildServer } from "../src/server.js";
import { prisma } from "../src/prisma.js";

const dto = (id: string) => ({
  id, method: "POST", path: "/", query: {}, headers: {}, body: null,
  bodyTruncated: false, contentType: null, sourceIp: null, receivedAt: "now",
});

describe("Hub", () => {
  it("delivers published requests only to subscribers of that token", () => {
    const hub = new Hub();
    const a: string[] = [];
    const b: string[] = [];
    hub.subscribe("tokA", (d) => a.push(d.id));
    hub.subscribe("tokB", (d) => b.push(d.id));
    hub.publish("tokA", dto("1") as any);
    expect(a).toEqual(["1"]);
    expect(b).toEqual([]);
  });

  it("stops delivering after unsubscribe", () => {
    const hub = new Hub();
    const got: string[] = [];
    const off = hub.subscribe("t", (d) => got.push(d.id));
    off();
    hub.publish("t", dto("x") as any);
    expect(got).toEqual([]);
  });
});

describe("SSE stream route", () => {
  it("pushes a captured request to a live subscriber", async () => {
    const app = buildServer();
    await app.ready();
    const create = await app.inject({ method: "POST", url: "/api/endpoints" });
    const token = create.json().token;

    const received: any[] = [];
    const off = app.hub.subscribe(token, (d) => received.push(d));

    await app.inject({
      method: "POST",
      url: `/e/${token}`,
      payload: "hi",
      headers: { "content-type": "text/plain" },
    });

    expect(received.length).toBe(1);
    expect(received[0].body).toBe("hi");
    off();
    await app.close();
    await prisma.$disconnect();
  });
});
