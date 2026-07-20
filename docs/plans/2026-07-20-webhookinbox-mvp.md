# WebhookInbox MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a working WebhookInbox MVP: issue a temporary public URL, capture every HTTP request sent to it, show it live in a dashboard, and auto-expire it — no login required.

**Architecture:** pnpm monorepo. `apps/api` is a Fastify + TypeScript service that owns the ingest endpoint (`/e/:token/*`), the JSON data API (`/api/*`), an in-process SSE hub for realtime, and a background expiry sweeper — all backed by PostgreSQL via Prisma. `apps/web` is a Next.js (App Router) dashboard that calls the API, renders list/detail views with JSON pretty-printing, and subscribes to the SSE stream. Endpoint ownership is anonymous: the random token in the URL is the access key; an `owner_session` cookie only powers the "my endpoints" convenience list.

**Tech Stack:** pnpm workspaces · TypeScript 5 · Fastify 4 · Prisma 5 · PostgreSQL 16 · Next.js 15 (App Router) / React 19 · Vitest · Docker Compose · Make.

## Global Constraints

- **Package manager: pnpm only.** Never run `npm`/`yarn`. Add deps with `pnpm add`. Never hand-edit `pnpm-lock.yaml`.
- **Node**: v20.x (repo runs on v20.19.4).
- **Local dev DB**: PostgreSQL in Docker via `make dev-up`. Do not run the production stack locally.
- **Migrations**: never edit/delete an applied migration in `apps/api/prisma/migrations/*`; add a new one.
- **Secrets**: `.env.development` is git-ignored; keep only keys (no values) in `.env.example`.
- **Commits**: one logical change per commit, `<type>: <desc>` (feat/fix/refactor/docs/test/chore). Branch off `develop`; never merge to `main` yourself.
- **Token**: endpoint token is an unguessable random string, base62, length ≥ 8.
- **Ingest contract**: a captured request always returns `200` (JSON `{"ok":true}`) unless the endpoint is missing/expired, which returns `410 Gone`.
- **Body cap**: store at most 256 KB of request body; truncate beyond that and flag it.
- **Retention**: keep at most the 100 most-recent requests per endpoint (older roll off); default endpoint TTL is 48h.
- **URL shape**: public capture URL is `${PUBLIC_BASE_URL}/e/{token}` (e.g. `http://localhost:4000/e/abc123` in dev).

---

## File Structure

```
webhookinbox/
├── package.json                       # root: pnpm workspaces + scripts
├── pnpm-workspace.yaml
├── tsconfig.base.json                 # shared TS config
├── docker-compose.yml                 # local postgres
├── Makefile                           # dev-up / dev-down / migrate
├── .env.example                       # keys only
├── apps/
│   ├── api/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── vitest.config.ts
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   └── migrations/…
│   │   └── src/
│   │       ├── config.ts              # env parsing
│   │       ├── prisma.ts              # PrismaClient singleton
│   │       ├── token.ts               # base62 token generator
│   │       ├── server.ts              # buildServer(): Fastify app (testable)
│   │       ├── index.ts               # entrypoint: buildServer().listen() + start sweeper
│   │       ├── repos/
│   │       │   ├── endpoint-repo.ts   # endpoint persistence
│   │       │   └── request-repo.ts    # request persistence + rollover
│   │       ├── realtime/
│   │       │   └── hub.ts             # in-process SSE pub/sub
│   │       ├── expiry/
│   │       │   └── sweeper.ts         # periodic delete of expired endpoints
│   │       └── routes/
│   │           ├── endpoints.ts       # POST/GET /api/endpoints, requests, stream
│   │           └── ingest.ts          # ALL /e/:token/*
│   └── web/
│       ├── package.json
│       ├── tsconfig.json
│       ├── next.config.ts
│       ├── vitest.config.ts
│       └── src/
│           ├── lib/api.ts             # typed API client + shared types
│           ├── lib/format.ts          # JSON detection/pretty-print helpers
│           ├── app/layout.tsx
│           ├── app/page.tsx           # home: issue endpoint
│           ├── app/e/[token]/page.tsx # dashboard (server shell)
│           └── app/e/[token]/inbox-client.tsx  # client: list/detail + SSE
```

**Interfaces are shared by copy** between api and web via `apps/web/src/lib/api.ts` (web mirrors the API's response types). No shared package in the MVP — YAGNI.

---

## Task 0: Monorepo scaffold & tooling

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.gitignore`, `.env.example`

**Interfaces:**
- Produces: pnpm workspace resolving `apps/*`; root scripts `dev`, `build`, `test`, `db:migrate`.

This is a setup task (no behavioral test); it exists so later tasks have a working workspace.

- [ ] **Step 1: Create `pnpm-workspace.yaml`**

```yaml
packages:
  - "apps/*"
```

- [ ] **Step 2: Create root `package.json`**

```json
{
  "name": "webhookinbox",
  "private": true,
  "packageManager": "pnpm@10.34.3",
  "engines": { "node": ">=20 <21" },
  "scripts": {
    "dev": "pnpm -r --parallel dev",
    "build": "pnpm -r build",
    "test": "pnpm -r test",
    "db:migrate": "pnpm --filter @whi/api db:migrate"
  }
}
```

- [ ] **Step 3: Create `tsconfig.base.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022"],
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "declaration": false,
    "noUncheckedIndexedAccess": true
  }
}
```

- [ ] **Step 4: Create `.gitignore`**

```gitignore
node_modules/
dist/
.next/
.env.development
.env.production
*.local
coverage/
```

- [ ] **Step 5: Create `.env.example` (keys only, no values)**

```dotenv
DATABASE_URL=
API_PORT=
PUBLIC_BASE_URL=
WEB_ORIGIN=
ENDPOINT_TTL_HOURS=
```

- [ ] **Step 6: Commit**

```bash
git add package.json pnpm-workspace.yaml tsconfig.base.json .gitignore .env.example
git commit -m "chore: scaffold pnpm monorepo"
```

---

## Task 1: Local Postgres, Prisma schema & first migration

**Files:**
- Create: `docker-compose.yml`, `Makefile`, `.env.development` (local, git-ignored — create manually), `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/prisma/schema.prisma`

**Interfaces:**
- Produces: running Postgres at `localhost:5432`; Prisma models `Endpoint` and `Request`; generated `@prisma/client`; `make dev-up` / `make db-migrate`.

- [ ] **Step 1: Create `docker-compose.yml`**

```yaml
services:
  db:
    image: postgres:16-alpine
    container_name: whi-db
    environment:
      POSTGRES_USER: whi
      POSTGRES_PASSWORD: whi
      POSTGRES_DB: whi
    ports:
      - "5432:5432"
    volumes:
      - whi-db-data:/var/lib/postgresql/data
volumes:
  whi-db-data:
```

- [ ] **Step 2: Create `Makefile`**

```makefile
.PHONY: dev-up dev-down db-migrate db-reset

dev-up:
	docker compose up -d db
	pnpm --filter @whi/api db:migrate

dev-down:
	docker compose down

db-migrate:
	pnpm --filter @whi/api db:migrate

db-reset:
	pnpm --filter @whi/api exec prisma migrate reset --force
```

- [ ] **Step 3: Create `.env.development` locally (git-ignored, not committed)**

```dotenv
DATABASE_URL=postgresql://whi:whi@localhost:5432/whi?schema=public
API_PORT=4000
PUBLIC_BASE_URL=http://localhost:4000
WEB_ORIGIN=http://localhost:3000
ENDPOINT_TTL_HOURS=48
```

- [ ] **Step 4: Create `apps/api/package.json`**

```json
{
  "name": "@whi/api",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch --env-file=../../.env.development src/index.ts",
    "build": "tsc -p tsconfig.json",
    "test": "vitest run",
    "db:migrate": "prisma migrate dev",
    "db:generate": "prisma generate"
  },
  "prisma": { "schema": "prisma/schema.prisma" }
}
```

- [ ] **Step 5: Install API dependencies**

Run:
```bash
pnpm --filter @whi/api add fastify @fastify/cookie @fastify/cors @prisma/client nanoid
pnpm --filter @whi/api add -D typescript tsx vitest prisma @types/node
```
Expected: deps added to `apps/api/package.json`, `pnpm-lock.yaml` updated.

- [ ] **Step 6: Create `apps/api/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "dist",
    "rootDir": "src",
    "types": ["node"]
  },
  "include": ["src"]
}
```

- [ ] **Step 7: Create `apps/api/prisma/schema.prisma`**

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model Endpoint {
  id           String    @id @default(cuid())
  token        String    @unique
  createdAt    DateTime  @default(now())
  expiresAt    DateTime
  ownerSession String?
  requests     Request[]

  @@index([expiresAt])
  @@index([ownerSession])
}

model Request {
  id          String   @id @default(cuid())
  endpoint    Endpoint @relation(fields: [endpointId], references: [id], onDelete: Cascade)
  endpointId  String
  method      String
  path        String
  query       Json
  headers     Json
  body        String?
  bodyTruncated Boolean @default(false)
  contentType String?
  sourceIp    String?
  receivedAt  DateTime @default(now())

  @@index([endpointId, receivedAt])
}
```

- [ ] **Step 8: Start DB and create the first migration**

Run:
```bash
docker compose up -d db
pnpm --filter @whi/api exec prisma migrate dev --name init
```
Expected: `apps/api/prisma/migrations/<ts>_init/` created; `@prisma/client` generated; "Your database is now in sync".

- [ ] **Step 9: Commit**

```bash
git add docker-compose.yml Makefile apps/api/package.json apps/api/tsconfig.json apps/api/prisma/schema.prisma apps/api/prisma/migrations pnpm-lock.yaml
git commit -m "feat: add postgres, prisma schema and init migration"
```

---

## Task 2: API bootstrap (config, prisma singleton, testable server, health)

**Files:**
- Create: `apps/api/src/config.ts`, `apps/api/src/prisma.ts`, `apps/api/src/server.ts`, `apps/api/src/index.ts`, `apps/api/vitest.config.ts`, `apps/api/test/health.test.ts`

**Interfaces:**
- Produces:
  - `config` — `{ port: number; publicBaseUrl: string; webOrigin: string; ttlHours: number }`.
  - `prisma` — shared `PrismaClient`.
  - `buildServer(): FastifyInstance` — app with cookie + cors registered and `GET /api/health` → `{ ok: true }`. No `.listen()` (so tests use `app.inject`).

- [ ] **Step 1: Create `apps/api/vitest.config.ts`**

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    env: {
      DATABASE_URL:
        process.env.DATABASE_URL ??
        "postgresql://whi:whi@localhost:5432/whi?schema=public",
      PUBLIC_BASE_URL: "http://localhost:4000",
      WEB_ORIGIN: "http://localhost:3000",
      ENDPOINT_TTL_HOURS: "48",
      API_PORT: "4000",
    },
  },
});
```

- [ ] **Step 2: Create `apps/api/src/config.ts`**

```ts
function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var: ${name}`);
  return v;
}

export const config = {
  port: Number(process.env.API_PORT ?? 4000),
  publicBaseUrl: required("PUBLIC_BASE_URL"),
  webOrigin: required("WEB_ORIGIN"),
  ttlHours: Number(process.env.ENDPOINT_TTL_HOURS ?? 48),
};
```

- [ ] **Step 3: Create `apps/api/src/prisma.ts`**

```ts
import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();
```

- [ ] **Step 4: Write the failing health test — `apps/api/test/health.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { buildServer } from "../src/server.js";

describe("health", () => {
  it("returns ok", async () => {
    const app = buildServer();
    const res = await app.inject({ method: "GET", url: "/api/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    await app.close();
  });
});
```

- [ ] **Step 5: Run it to confirm it fails**

Run: `pnpm --filter @whi/api test`
Expected: FAIL — cannot find `../src/server.js`.

- [ ] **Step 6: Create `apps/api/src/server.ts`**

```ts
import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import { config } from "./config.js";

export function buildServer(): FastifyInstance {
  const app = Fastify({
    logger: false,
    bodyLimit: 1024 * 1024, // 1 MB hard cap at transport; we truncate to 256KB when storing
  });

  app.register(cookie);
  app.register(cors, { origin: config.webOrigin, credentials: true });

  app.get("/api/health", async () => ({ ok: true }));

  return app;
}
```

- [ ] **Step 7: Create `apps/api/src/index.ts`**

```ts
import { buildServer } from "./server.js";
import { config } from "./config.js";

const app = buildServer();
app
  .listen({ port: config.port, host: "0.0.0.0" })
  .then(() => console.log(`api listening on :${config.port}`))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
```

- [ ] **Step 8: Run the test to confirm it passes**

Run: `pnpm --filter @whi/api test`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add apps/api/src/config.ts apps/api/src/prisma.ts apps/api/src/server.ts apps/api/src/index.ts apps/api/vitest.config.ts apps/api/test/health.test.ts
git commit -m "feat: bootstrap fastify api with health check"
```

---

## Task 3: Token generator (F1 building block)

**Files:**
- Create: `apps/api/src/token.ts`, `apps/api/test/token.test.ts`

**Interfaces:**
- Produces: `generateToken(length = 10): string` — base62 (`[0-9A-Za-z]`), length ≥ 8, cryptographically random.

- [ ] **Step 1: Write the failing test — `apps/api/test/token.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { generateToken } from "../src/token.js";

describe("generateToken", () => {
  it("is base62 and default length 10", () => {
    const t = generateToken();
    expect(t).toMatch(/^[0-9A-Za-z]{10}$/);
  });

  it("honors a custom length >= 8", () => {
    expect(generateToken(8)).toHaveLength(8);
  });

  it("is effectively unique across many calls", () => {
    const set = new Set(Array.from({ length: 5000 }, () => generateToken()));
    expect(set.size).toBe(5000);
  });
});
```

- [ ] **Step 2: Run to confirm failure**

Run: `pnpm --filter @whi/api test token`
Expected: FAIL — cannot find `../src/token.js`.

- [ ] **Step 3: Create `apps/api/src/token.ts`**

```ts
import { customAlphabet } from "nanoid";

const ALPHABET =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

export function generateToken(length = 10): string {
  if (length < 8) throw new Error("token length must be >= 8");
  return customAlphabet(ALPHABET, length)();
}
```

- [ ] **Step 4: Run to confirm pass**

Run: `pnpm --filter @whi/api test token`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/token.ts apps/api/test/token.test.ts
git commit -m "feat: add base62 token generator"
```

---

## Task 4: Endpoint repository & creation route (F1)

**Files:**
- Create: `apps/api/src/repos/endpoint-repo.ts`, `apps/api/src/routes/endpoints.ts`, `apps/api/test/endpoints.test.ts`
- Modify: `apps/api/src/server.ts` (register routes)

**Interfaces:**
- Consumes: `generateToken` (Task 3), `prisma` (Task 2), `config.ttlHours`, `config.publicBaseUrl`.
- Produces:
  - `createEndpoint(ownerSession: string): Promise<EndpointDTO>` where
    `EndpointDTO = { token: string; url: string; createdAt: string; expiresAt: string }`.
  - `getEndpointByToken(token): Promise<{ id: string; token: string; expiresAt: Date } | null>`.
  - `listEndpointsBySession(ownerSession): Promise<EndpointDTO[]>`.
  - Route `POST /api/endpoints` → 201 `EndpointDTO`, sets `owner_session` httpOnly cookie if absent.
  - Route `GET /api/endpoints` → 200 `EndpointDTO[]` for the cookie's session (empty array if none).

- [ ] **Step 1: Write the failing test — `apps/api/test/endpoints.test.ts`**

```ts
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
```

- [ ] **Step 2: Run to confirm failure**

Run: `pnpm --filter @whi/api test endpoints`
Expected: FAIL — route returns 404.

- [ ] **Step 3: Create `apps/api/src/repos/endpoint-repo.ts`**

```ts
import { prisma } from "../prisma.js";
import { config } from "../config.js";
import { generateToken } from "../token.js";

export interface EndpointDTO {
  token: string;
  url: string;
  createdAt: string;
  expiresAt: string;
}

function toDTO(e: { token: string; createdAt: Date; expiresAt: Date }): EndpointDTO {
  return {
    token: e.token,
    url: `${config.publicBaseUrl}/e/${e.token}`,
    createdAt: e.createdAt.toISOString(),
    expiresAt: e.expiresAt.toISOString(),
  };
}

export async function createEndpoint(ownerSession: string): Promise<EndpointDTO> {
  const expiresAt = new Date(Date.now() + config.ttlHours * 3600 * 1000);
  const e = await prisma.endpoint.create({
    data: { token: generateToken(), expiresAt, ownerSession },
  });
  return toDTO(e);
}

export async function getEndpointByToken(token: string) {
  return prisma.endpoint.findUnique({
    where: { token },
    select: { id: true, token: true, expiresAt: true },
  });
}

export async function listEndpointsBySession(ownerSession: string): Promise<EndpointDTO[]> {
  const rows = await prisma.endpoint.findMany({
    where: { ownerSession, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(toDTO);
}
```

- [ ] **Step 4: Create `apps/api/src/routes/endpoints.ts`**

```ts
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
```

- [ ] **Step 5: Register routes in `apps/api/src/server.ts`**

Add the import near the top and register before `return app;`:

```ts
import { endpointRoutes } from "./routes/endpoints.js";
```
```ts
  app.register(endpointRoutes);

  return app;
```

- [ ] **Step 6: Run to confirm pass (DB must be up: `docker compose up -d db`)**

Run: `pnpm --filter @whi/api test endpoints`
Expected: PASS (both cases).

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/repos/endpoint-repo.ts apps/api/src/routes/endpoints.ts apps/api/src/server.ts apps/api/test/endpoints.test.ts
git commit -m "feat: endpoint creation and per-session listing"
```

---

## Task 5: Request repository with rollover + body truncation (F2 storage, NFR)

**Files:**
- Create: `apps/api/src/repos/request-repo.ts`, `apps/api/test/request-repo.test.ts`

**Interfaces:**
- Consumes: `prisma`.
- Produces:
  - Constants `MAX_BODY_BYTES = 262144` (256 KB), `MAX_REQUESTS_PER_ENDPOINT = 100`.
  - `truncateBody(raw: string | null): { body: string | null; truncated: boolean }`.
  - `saveRequest(input: SaveRequestInput): Promise<RequestDTO>` — persists then rolls off requests beyond the 100 newest for that endpoint.
  - Types:
    ```ts
    interface SaveRequestInput {
      endpointId: string; method: string; path: string;
      query: Record<string, unknown>; headers: Record<string, unknown>;
      body: string | null; contentType: string | null; sourceIp: string | null;
    }
    interface RequestDTO {
      id: string; method: string; path: string;
      query: Record<string, unknown>; headers: Record<string, unknown>;
      body: string | null; bodyTruncated: boolean;
      contentType: string | null; sourceIp: string | null; receivedAt: string;
    }
    ```

- [ ] **Step 1: Write the failing test — `apps/api/test/request-repo.test.ts`**

```ts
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
```

- [ ] **Step 2: Run to confirm failure**

Run: `pnpm --filter @whi/api test request-repo`
Expected: FAIL — cannot find module.

- [ ] **Step 3: Create `apps/api/src/repos/request-repo.ts`**

```ts
import { prisma } from "../prisma.js";

export const MAX_BODY_BYTES = 262144; // 256 KB
export const MAX_REQUESTS_PER_ENDPOINT = 100;

export interface SaveRequestInput {
  endpointId: string;
  method: string;
  path: string;
  query: Record<string, unknown>;
  headers: Record<string, unknown>;
  body: string | null;
  contentType: string | null;
  sourceIp: string | null;
}

export interface RequestDTO {
  id: string;
  method: string;
  path: string;
  query: Record<string, unknown>;
  headers: Record<string, unknown>;
  body: string | null;
  bodyTruncated: boolean;
  contentType: string | null;
  sourceIp: string | null;
  receivedAt: string;
}

export function truncateBody(raw: string | null): { body: string | null; truncated: boolean } {
  if (raw == null) return { body: null, truncated: false };
  if (Buffer.byteLength(raw) <= MAX_BODY_BYTES) return { body: raw, truncated: false };
  // Trim by bytes; slice on a safe boundary.
  const buf = Buffer.from(raw).subarray(0, MAX_BODY_BYTES);
  return { body: buf.toString("utf8"), truncated: true };
}

export async function saveRequest(input: SaveRequestInput): Promise<RequestDTO> {
  const { body, truncated } = truncateBody(input.body);
  const row = await prisma.request.create({
    data: {
      endpointId: input.endpointId,
      method: input.method,
      path: input.path,
      query: input.query as object,
      headers: input.headers as object,
      body,
      bodyTruncated: truncated,
      contentType: input.contentType,
      sourceIp: input.sourceIp,
    },
  });

  // Rollover: delete anything older than the newest N.
  const survivors = await prisma.request.findMany({
    where: { endpointId: input.endpointId },
    orderBy: { receivedAt: "desc" },
    take: MAX_REQUESTS_PER_ENDPOINT,
    select: { id: true },
  });
  await prisma.request.deleteMany({
    where: { endpointId: input.endpointId, id: { notin: survivors.map((s) => s.id) } as any },
  });

  return toDTO(row);
}

function toDTO(r: {
  id: string; method: string; path: string; query: unknown; headers: unknown;
  body: string | null; bodyTruncated: boolean; contentType: string | null;
  sourceIp: string | null; receivedAt: Date;
}): RequestDTO {
  return {
    id: r.id,
    method: r.method,
    path: r.path,
    query: (r.query ?? {}) as Record<string, unknown>,
    headers: (r.headers ?? {}) as Record<string, unknown>,
    body: r.body,
    bodyTruncated: r.bodyTruncated,
    contentType: r.contentType,
    sourceIp: r.sourceIp,
    receivedAt: r.receivedAt.toISOString(),
  };
}
```

> Note: fix the `deleteMany` filter key — Prisma uses `notIn`, not `notin`. Use:
> ```ts
> where: { endpointId: input.endpointId, id: { notIn: survivors.map((s) => s.id) } },
> ```

- [ ] **Step 4: Apply the `notIn` correction shown in the note above.**

- [ ] **Step 5: Run to confirm pass**

Run: `pnpm --filter @whi/api test request-repo`
Expected: PASS (truncate + rollover).

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/repos/request-repo.ts apps/api/test/request-repo.test.ts
git commit -m "feat: request repo with body truncation and rollover"
```

---

## Task 6: Ingest route — capture every request (F2), expiry → 410

**Files:**
- Create: `apps/api/src/routes/ingest.ts`, `apps/api/test/ingest.test.ts`
- Modify: `apps/api/src/server.ts` (register ingest; keep raw body as string)

**Interfaces:**
- Consumes: `getEndpointByToken` (Task 4), `saveRequest`/`RequestDTO` (Task 5).
- Produces: route `ALL /e/:token/*` and `ALL /e/:token`:
  - unknown or expired token → `410` `{ error: "gone" }`.
  - otherwise capture (method, sub-path after token, query, headers, raw body, content-type, client IP) → `200` `{ ok: true }`.
  - **Exposes** `app` decoration is not needed; the saved `RequestDTO` will be broadcast in Task 8 (this task just persists).

- [ ] **Step 1: Add a content-type-agnostic raw body parser in `apps/api/src/server.ts`**

Add after the cors registration, before route registration:

```ts
  // Capture the raw body as a string for ALL content types (ingest needs verbatim payloads).
  app.addContentTypeParser("*", { parseAs: "string" }, (_req, body, done) => {
    done(null, body);
  });
```

- [ ] **Step 2: Write the failing test — `apps/api/test/ingest.test.ts`**

```ts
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
```

- [ ] **Step 3: Run to confirm failure**

Run: `pnpm --filter @whi/api test ingest`
Expected: FAIL — 404 instead of 200/410.

- [ ] **Step 4: Create `apps/api/src/routes/ingest.ts`**

```ts
import type { FastifyInstance, FastifyRequest } from "fastify";
import { getEndpointByToken } from "../repos/endpoint-repo.js";
import { saveRequest } from "../repos/request-repo.js";

function subPath(req: FastifyRequest, token: string): string {
  // req.url is like "/e/<token>/hook?x=1" — strip the "/e/<token>" prefix and the query.
  const path = req.url.split("?")[0] ?? "";
  const prefix = `/e/${token}`;
  const rest = path.slice(prefix.length);
  return rest === "" ? "/" : rest;
}

async function handle(app: FastifyInstance, req: FastifyRequest, reply: any) {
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

  // Task 8 will broadcast `saved` over SSE here.
  app.broadcastRequest?.(token, saved);

  return reply.code(200).send({ ok: true });
}

export async function ingestRoutes(app: FastifyInstance) {
  app.route({ method: ["GET","POST","PUT","PATCH","DELETE","HEAD","OPTIONS"], url: "/e/:token", handler: (req, reply) => handle(app, req, reply) });
  app.route({ method: ["GET","POST","PUT","PATCH","DELETE","HEAD","OPTIONS"], url: "/e/:token/*", handler: (req, reply) => handle(app, req, reply) });
}
```

> `app.broadcastRequest` is optional here and wired in Task 8. Declared via module augmentation there; the `?.` guard keeps this task runnable standalone.

- [ ] **Step 5: Register ingest in `apps/api/src/server.ts`** (after `endpointRoutes`)

```ts
import { ingestRoutes } from "./routes/ingest.js";
```
```ts
  app.register(ingestRoutes);
```

- [ ] **Step 6: Run to confirm pass**

Run: `pnpm --filter @whi/api test ingest`
Expected: PASS (capture + both 410 cases).

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/routes/ingest.ts apps/api/src/server.ts apps/api/test/ingest.test.ts
git commit -m "feat: capture ingest route with expiry gone response"
```

---

## Task 7: Requests read API (F2 data for dashboard)

**Files:**
- Modify: `apps/api/src/repos/endpoint-repo.ts` (add `getEndpointMeta`), `apps/api/src/repos/request-repo.ts` (add `listRequests`), `apps/api/src/routes/endpoints.ts` (add read routes)
- Create: `apps/api/test/requests-read.test.ts`

**Interfaces:**
- Consumes: existing repos.
- Produces:
  - `getEndpointMeta(token): Promise<{ token, createdAt, expiresAt, url } | null>` (reuse `EndpointDTO` shape, no owner check — token is the key).
  - `listRequests(endpointId): Promise<RequestDTO[]>` — newest first, capped at 100.
  - Route `GET /api/endpoints/:token` → 200 `EndpointDTO` | 410 if missing/expired.
  - Route `GET /api/endpoints/:token/requests` → 200 `RequestDTO[]` | 410.

- [ ] **Step 1: Write the failing test — `apps/api/test/requests-read.test.ts`**

```ts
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
```

- [ ] **Step 2: Run to confirm failure**

Run: `pnpm --filter @whi/api test requests-read`
Expected: FAIL — routes 404.

- [ ] **Step 3: Add `getEndpointMeta` to `apps/api/src/repos/endpoint-repo.ts`**

```ts
export async function getEndpointMeta(token: string): Promise<EndpointDTO | null> {
  const e = await prisma.endpoint.findUnique({ where: { token } });
  if (!e || e.expiresAt.getTime() <= Date.now()) return null;
  return toDTO(e);
}
```

- [ ] **Step 4: Add `listRequests` to `apps/api/src/repos/request-repo.ts`**

```ts
export async function listRequests(endpointId: string): Promise<RequestDTO[]> {
  const rows = await prisma.request.findMany({
    where: { endpointId },
    orderBy: { receivedAt: "desc" },
    take: MAX_REQUESTS_PER_ENDPOINT,
  });
  return rows.map(toDTO);
}
```

- [ ] **Step 5: Add read routes in `apps/api/src/routes/endpoints.ts`**

Add imports:
```ts
import { getEndpointByToken, getEndpointMeta } from "../repos/endpoint-repo.js";
import { listRequests } from "../repos/request-repo.js";
```
Add inside `endpointRoutes`:
```ts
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
```

- [ ] **Step 6: Run to confirm pass**

Run: `pnpm --filter @whi/api test requests-read`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/repos/endpoint-repo.ts apps/api/src/repos/request-repo.ts apps/api/src/routes/endpoints.ts apps/api/test/requests-read.test.ts
git commit -m "feat: endpoint meta and requests read api"
```

---

## Task 8: Realtime SSE hub + stream route (F3)

**Files:**
- Create: `apps/api/src/realtime/hub.ts`, `apps/api/test/hub.test.ts`
- Modify: `apps/api/src/server.ts` (decorate `broadcastRequest`, add `/stream` route), `apps/api/src/routes/ingest.ts` (already calls `app.broadcastRequest?.`)

**Interfaces:**
- Consumes: `RequestDTO` (Task 5).
- Produces:
  - `Hub` class: `subscribe(token, send: (dto: RequestDTO) => void): () => void` (returns unsubscribe); `publish(token, dto): void`.
  - Fastify decoration `app.broadcastRequest(token, dto): void`.
  - Route `GET /api/endpoints/:token/stream` → SSE stream (`content-type: text/event-stream`), emits `data: <json RequestDTO>\n\n` per new request; sends `: ping\n\n` keepalive.
  - Module augmentation so `app.broadcastRequest` is typed.

- [ ] **Step 1: Write the failing unit test — `apps/api/test/hub.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { Hub } from "../src/realtime/hub.js";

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
```

- [ ] **Step 2: Run to confirm failure**

Run: `pnpm --filter @whi/api test hub`
Expected: FAIL — cannot find module.

- [ ] **Step 3: Create `apps/api/src/realtime/hub.ts`**

```ts
import type { RequestDTO } from "../repos/request-repo.js";

type Listener = (dto: RequestDTO) => void;

export class Hub {
  private channels = new Map<string, Set<Listener>>();

  subscribe(token: string, listener: Listener): () => void {
    let set = this.channels.get(token);
    if (!set) { set = new Set(); this.channels.set(token, set); }
    set.add(listener);
    return () => {
      set!.delete(listener);
      if (set!.size === 0) this.channels.delete(token);
    };
  }

  publish(token: string, dto: RequestDTO): void {
    const set = this.channels.get(token);
    if (!set) return;
    for (const l of set) l(dto);
  }
}
```

- [ ] **Step 4: Run the hub test to confirm pass**

Run: `pnpm --filter @whi/api test hub`
Expected: PASS.

- [ ] **Step 5: Wire the hub into `apps/api/src/server.ts`**

Add imports:
```ts
import { Hub } from "./realtime/hub.js";
import type { RequestDTO } from "./repos/request-repo.js";
import { getEndpointByToken } from "./repos/endpoint-repo.js";
```
Add module augmentation at the top of the file (after imports):
```ts
declare module "fastify" {
  interface FastifyInstance {
    hub: Hub;
    broadcastRequest(token: string, dto: RequestDTO): void;
  }
}
```
Inside `buildServer`, after `app.register(cors, …)`:
```ts
  const hub = new Hub();
  app.decorate("hub", hub);
  app.decorate("broadcastRequest", (token: string, dto: RequestDTO) => hub.publish(token, dto));
```
Add the SSE route (before `return app;`):
```ts
  app.get("/api/endpoints/:token/stream", async (req, reply) => {
    const { token } = req.params as { token: string };
    const endpoint = await getEndpointByToken(token);
    if (!endpoint || endpoint.expiresAt.getTime() <= Date.now()) {
      return reply.code(410).send({ error: "gone" });
    }

    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": config.webOrigin,
      "Access-Control-Allow-Credentials": "true",
    });
    reply.raw.write(": connected\n\n");

    const unsubscribe = app.hub.subscribe(token, (dto) => {
      reply.raw.write(`data: ${JSON.stringify(dto)}\n\n`);
    });
    const ping = setInterval(() => reply.raw.write(": ping\n\n"), 25000);

    req.raw.on("close", () => { clearInterval(ping); unsubscribe(); });
    return reply; // keep connection open
  });
```

- [ ] **Step 6: Add an integration test for the stream — append to `apps/api/test/hub.test.ts`**

```ts
import { buildServer } from "../src/server.js";
import { prisma } from "../src/prisma.js";

describe("SSE stream route", () => {
  it("pushes a captured request to a live subscriber", async () => {
    const app = buildServer();
    await app.ready();
    const create = await app.inject({ method: "POST", url: "/api/endpoints" });
    const token = create.json().token;

    const received: any[] = [];
    const off = app.hub.subscribe(token, (d) => received.push(d));

    await app.inject({ method: "POST", url: `/e/${token}`, payload: "hi",
      headers: { "content-type": "text/plain" } });

    expect(received.length).toBe(1);
    expect(received[0].body).toBe("hi");
    off();
    await app.close();
    await prisma.$disconnect();
  });
});
```

> Rationale: exercising a raw SSE socket in `app.inject` is awkward, so we assert the ingest→hub publish wiring directly via `app.hub.subscribe`. The HTTP SSE framing is verified manually in Task 14.

- [ ] **Step 7: Run to confirm pass**

Run: `pnpm --filter @whi/api test hub`
Expected: PASS (unit + integration).

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/realtime/hub.ts apps/api/src/server.ts apps/api/test/hub.test.ts
git commit -m "feat: realtime SSE hub and stream route"
```

---

## Task 9: Auto-expiry sweeper (F4)

**Files:**
- Create: `apps/api/src/expiry/sweeper.ts`, `apps/api/test/sweeper.test.ts`
- Modify: `apps/api/src/index.ts` (start the sweeper on boot)

**Interfaces:**
- Consumes: `prisma`.
- Produces:
  - `sweepExpired(now = new Date()): Promise<number>` — deletes endpoints with `expiresAt <= now` (cascades to their requests), returns count deleted.
  - `startSweeper(intervalMs = 60000): () => void` — runs `sweepExpired` on an interval; returns a stop function.

- [ ] **Step 1: Write the failing test — `apps/api/test/sweeper.test.ts`**

```ts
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
```

- [ ] **Step 2: Run to confirm failure**

Run: `pnpm --filter @whi/api test sweeper`
Expected: FAIL — cannot find module.

- [ ] **Step 3: Create `apps/api/src/expiry/sweeper.ts`**

```ts
import { prisma } from "../prisma.js";

export async function sweepExpired(now = new Date()): Promise<number> {
  // onDelete: Cascade on Request removes child rows automatically.
  const res = await prisma.endpoint.deleteMany({
    where: { expiresAt: { lte: now } },
  });
  return res.count;
}

export function startSweeper(intervalMs = 60_000): () => void {
  const timer = setInterval(() => {
    sweepExpired().catch((err) => console.error("sweep failed", err));
  }, intervalMs);
  return () => clearInterval(timer);
}
```

- [ ] **Step 4: Run to confirm pass**

Run: `pnpm --filter @whi/api test sweeper`
Expected: PASS.

- [ ] **Step 5: Start the sweeper in `apps/api/src/index.ts`**

Add import and call after a successful listen:
```ts
import { startSweeper } from "./expiry/sweeper.js";
```
```ts
  .then(() => {
    console.log(`api listening on :${config.port}`);
    startSweeper();
  })
```

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/expiry/sweeper.ts apps/api/src/index.ts apps/api/test/sweeper.test.ts
git commit -m "feat: auto-expiry sweeper for endpoints and requests"
```

---

## Task 10: Basic abuse limits — rate limit endpoint creation (NFR)

**Files:**
- Modify: `apps/api/src/routes/endpoints.ts` (rate-limit `POST /api/endpoints`)
- Create: `apps/api/test/rate-limit.test.ts`

**Interfaces:**
- Consumes: `@fastify/rate-limit`.
- Produces: `POST /api/endpoints` limited to `10` creations per `60s` per IP → `429` when exceeded.

- [ ] **Step 1: Install the plugin**

Run: `pnpm --filter @whi/api add @fastify/rate-limit`
Expected: dependency added.

- [ ] **Step 2: Write the failing test — `apps/api/test/rate-limit.test.ts`**

```ts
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
```

- [ ] **Step 3: Run to confirm failure**

Run: `pnpm --filter @whi/api test rate-limit`
Expected: FAIL — never returns 429.

- [ ] **Step 4: Register a scoped rate limit in `apps/api/src/routes/endpoints.ts`**

Add import:
```ts
import rateLimit from "@fastify/rate-limit";
```
At the top of `endpointRoutes`, before defining routes, register it inside an encapsulated scope for the POST only. Replace the `app.post("/api/endpoints", …)` registration with:
```ts
  await app.register(async (scoped) => {
    await scoped.register(rateLimit, { max: 10, timeWindow: "1 minute" });
    scoped.post("/api/endpoints", async (req, reply) => {
      const sid = ensureSession(req, reply);
      const dto = await createEndpoint(sid);
      return reply.code(201).send(dto);
    });
  });
```
Ensure the server trusts the forwarded IP: in `buildServer` set `Fastify({ trustProxy: true, … })`.

- [ ] **Step 5: Run to confirm pass**

Run: `pnpm --filter @whi/api test rate-limit`
Expected: PASS. Then run the full API suite: `pnpm --filter @whi/api test` → all green.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/routes/endpoints.ts apps/api/src/server.ts apps/api/test/rate-limit.test.ts pnpm-lock.yaml
git commit -m "feat: rate limit endpoint creation"
```

---

## Task 11: Web app bootstrap (Next.js) + API client & formatting helpers

**Files:**
- Create: `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/next.config.ts`, `apps/web/vitest.config.ts`, `apps/web/src/lib/api.ts`, `apps/web/src/lib/format.ts`, `apps/web/src/app/layout.tsx`, `apps/web/test/format.test.ts`

**Interfaces:**
- Produces:
  - `apps/web/src/lib/api.ts`:
    ```ts
    export interface EndpointDTO { token: string; url: string; createdAt: string; expiresAt: string }
    export interface RequestDTO {
      id: string; method: string; path: string;
      query: Record<string, unknown>; headers: Record<string, unknown>;
      body: string | null; bodyTruncated: boolean;
      contentType: string | null; sourceIp: string | null; receivedAt: string;
    }
    export const API_BASE: string;             // from NEXT_PUBLIC_API_BASE
    export function createEndpoint(): Promise<EndpointDTO>;
    export function getEndpoint(token: string): Promise<EndpointDTO>;
    export function getRequests(token: string): Promise<RequestDTO[]>;
    export function streamUrl(token: string): string;
    ```
  - `apps/web/src/lib/format.ts`: `tryParseJson(raw: string | null): { pretty: string; isJson: boolean }`.

- [ ] **Step 1: Install web dependencies**

Run:
```bash
pnpm --filter @whi/web add next@15 react@19 react-dom@19
pnpm --filter @whi/web add -D typescript @types/react @types/node vitest
```
(First create `apps/web/package.json` from Step 2 so the filter resolves; if pnpm errors on missing package, create the file first then install.)

- [ ] **Step 2: Create `apps/web/package.json`**

```json
{
  "name": "@whi/web",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "next dev -p 3000",
    "build": "next build",
    "start": "next start -p 3000",
    "test": "vitest run"
  }
}
```

- [ ] **Step 3: Create `apps/web/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "jsx": "preserve",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "plugins": [{ "name": "next" }],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "noEmit": true,
    "paths": { "@/*": ["./src/*"] }
  },
  "include": ["src", "next-env.d.ts", ".next/types/**/*.ts"]
}
```

- [ ] **Step 4: Create `apps/web/next.config.ts`**

```ts
import type { NextConfig } from "next";
const config: NextConfig = { reactStrictMode: true };
export default config;
```

- [ ] **Step 5: Create `apps/web/vitest.config.ts`**

```ts
import { defineConfig } from "vitest/config";
export default defineConfig({
  test: { environment: "node", include: ["test/**/*.test.ts"] },
});
```

- [ ] **Step 6: Write the failing format test — `apps/web/test/format.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { tryParseJson } from "../src/lib/format.js";

describe("tryParseJson", () => {
  it("pretty-prints valid json", () => {
    const r = tryParseJson('{"a":1}');
    expect(r.isJson).toBe(true);
    expect(r.pretty).toBe('{\n  "a": 1\n}');
  });
  it("returns raw for non-json", () => {
    const r = tryParseJson("hello");
    expect(r.isJson).toBe(false);
    expect(r.pretty).toBe("hello");
  });
  it("handles null", () => {
    expect(tryParseJson(null)).toEqual({ pretty: "", isJson: false });
  });
});
```

- [ ] **Step 7: Run to confirm failure**

Run: `pnpm --filter @whi/web test`
Expected: FAIL — cannot find module.

- [ ] **Step 8: Create `apps/web/src/lib/format.ts`**

```ts
export function tryParseJson(raw: string | null): { pretty: string; isJson: boolean } {
  if (raw == null || raw === "") return { pretty: "", isJson: false };
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return { pretty: JSON.stringify(parsed, null, 2), isJson: true };
    }
    return { pretty: raw, isJson: false };
  } catch {
    return { pretty: raw, isJson: false };
  }
}
```

- [ ] **Step 9: Create `apps/web/src/lib/api.ts`**

```ts
export interface EndpointDTO { token: string; url: string; createdAt: string; expiresAt: string }
export interface RequestDTO {
  id: string; method: string; path: string;
  query: Record<string, unknown>; headers: Record<string, unknown>;
  body: string | null; bodyTruncated: boolean;
  contentType: string | null; sourceIp: string | null; receivedAt: string;
}

export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:4000";

export async function createEndpoint(): Promise<EndpointDTO> {
  const res = await fetch(`${API_BASE}/api/endpoints`, { method: "POST", credentials: "include" });
  if (!res.ok) throw new Error(`createEndpoint failed: ${res.status}`);
  return res.json();
}

export async function getEndpoint(token: string): Promise<EndpointDTO> {
  const res = await fetch(`${API_BASE}/api/endpoints/${token}`, { credentials: "include" });
  if (!res.ok) throw new Error(`getEndpoint failed: ${res.status}`);
  return res.json();
}

export async function getRequests(token: string): Promise<RequestDTO[]> {
  const res = await fetch(`${API_BASE}/api/endpoints/${token}/requests`, { credentials: "include" });
  if (!res.ok) throw new Error(`getRequests failed: ${res.status}`);
  return res.json();
}

export function streamUrl(token: string): string {
  return `${API_BASE}/api/endpoints/${token}/stream`;
}
```

- [ ] **Step 10: Create `apps/web/src/app/layout.tsx`**

```tsx
export const metadata = { title: "WebhookInbox" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "ui-sans-serif, system-ui", margin: 0 }}>{children}</body>
    </html>
  );
}
```

- [ ] **Step 11: Run to confirm pass**

Run: `pnpm --filter @whi/web test`
Expected: PASS.

- [ ] **Step 12: Commit**

```bash
git add apps/web/package.json apps/web/tsconfig.json apps/web/next.config.ts apps/web/vitest.config.ts apps/web/src/lib apps/web/src/app/layout.tsx apps/web/test/format.test.ts pnpm-lock.yaml
git commit -m "feat: bootstrap next.js web app with api client and json formatter"
```

---

## Task 12: Home page — issue an endpoint (F1 UI)

**Files:**
- Create: `apps/web/src/app/page.tsx`

**Interfaces:**
- Consumes: `createEndpoint` (Task 11).
- Produces: a client page with a "Create inbox URL" button; on success it shows the URL with a copy button and a link to `/e/{token}`.

- [ ] **Step 1: Create `apps/web/src/app/page.tsx`**

```tsx
"use client";
import { useState } from "react";
import Link from "next/link";
import { createEndpoint, type EndpointDTO } from "@/lib/api";

export default function Home() {
  const [ep, setEp] = useState<EndpointDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onCreate() {
    setLoading(true); setError(null);
    try { setEp(await createEndpoint()); }
    catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }

  return (
    <main style={{ maxWidth: 720, margin: "60px auto", padding: "0 20px" }}>
      <h1>WebhookInbox</h1>
      <p>Get a temporary URL, point your webhook at it, watch requests arrive live.</p>
      <button onClick={onCreate} disabled={loading}>
        {loading ? "Creating…" : "Create inbox URL"}
      </button>
      {error && <p style={{ color: "crimson" }}>{error}</p>}
      {ep && (
        <div style={{ marginTop: 24 }}>
          <code style={{ background: "#f4f4f5", padding: "6px 10px", borderRadius: 6 }}>{ep.url}</code>
          <button style={{ marginLeft: 8 }} onClick={() => navigator.clipboard.writeText(ep.url)}>Copy</button>
          <p style={{ marginTop: 12 }}>
            <Link href={`/e/${ep.token}`}>Open dashboard →</Link>
          </p>
          <p style={{ color: "#666", fontSize: 13 }}>
            Expires {new Date(ep.expiresAt).toLocaleString()}
          </p>
        </div>
      )}
    </main>
  );
}
```

- [ ] **Step 2: Manual smoke check**

Run the stack (`make dev-up` then `pnpm dev`), open `http://localhost:3000`, click "Create inbox URL", confirm a URL appears and Copy works.
Expected: URL like `http://localhost:4000/e/<token>` shown; dashboard link present.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/app/page.tsx
git commit -m "feat: home page to issue inbox endpoints"
```

---

## Task 13: Dashboard — list/detail + JSON pretty-print + live SSE (F2, F3 UI)

**Files:**
- Create: `apps/web/src/app/e/[token]/page.tsx`, `apps/web/src/app/e/[token]/inbox-client.tsx`

**Interfaces:**
- Consumes: `getEndpoint`, `getRequests`, `streamUrl`, `RequestDTO` (Task 11); `tryParseJson` (Task 11).
- Produces: dashboard at `/e/:token` that loads initial requests, subscribes to SSE for new ones (prepended live), shows a list (method · path · time) and a detail pane (headers, query, body pretty-printed when JSON, source IP, truncation flag).

- [ ] **Step 1: Create the server shell `apps/web/src/app/e/[token]/page.tsx`**

```tsx
import InboxClient from "./inbox-client";

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <InboxClient token={token} />;
}
```

- [ ] **Step 2: Create `apps/web/src/app/e/[token]/inbox-client.tsx`**

```tsx
"use client";
import { useEffect, useState } from "react";
import { getEndpoint, getRequests, streamUrl, type EndpointDTO, type RequestDTO } from "@/lib/api";
import { tryParseJson } from "@/lib/format";

export default function InboxClient({ token }: { token: string }) {
  const [ep, setEp] = useState<EndpointDTO | null>(null);
  const [requests, setRequests] = useState<RequestDTO[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    getEndpoint(token).then(setEp).catch(() => setGone(true));
    getRequests(token).then(setRequests).catch(() => setGone(true));
  }, [token]);

  useEffect(() => {
    const es = new EventSource(streamUrl(token), { withCredentials: true });
    es.onmessage = (evt) => {
      const dto = JSON.parse(evt.data) as RequestDTO;
      setRequests((prev) => [dto, ...prev].slice(0, 100));
    };
    es.onerror = () => { /* EventSource auto-reconnects */ };
    return () => es.close();
  }, [token]);

  if (gone) return <main style={{ padding: 40 }}><h2>This inbox has expired or does not exist.</h2></main>;

  const active = requests.find((r) => r.id === selected) ?? requests[0] ?? null;

  return (
    <main style={{ display: "flex", gap: 16, padding: 16, height: "100vh", boxSizing: "border-box" }}>
      <section style={{ width: 320, overflow: "auto", borderRight: "1px solid #eee" }}>
        <h3 style={{ margin: "0 0 8px" }}>Inbox</h3>
        {ep && <p style={{ fontSize: 12, color: "#666" }}>Expires {new Date(ep.expiresAt).toLocaleString()}</p>}
        {requests.length === 0 && <p style={{ color: "#999" }}>Waiting for requests…</p>}
        {requests.map((r) => (
          <div key={r.id} onClick={() => setSelected(r.id)}
            style={{ padding: 8, cursor: "pointer",
              background: (active?.id === r.id) ? "#eef" : "transparent", borderRadius: 6 }}>
            <strong>{r.method}</strong> <span>{r.path}</span>
            <div style={{ fontSize: 11, color: "#888" }}>{new Date(r.receivedAt).toLocaleTimeString()}</div>
          </div>
        ))}
      </section>

      <section style={{ flex: 1, overflow: "auto" }}>
        {!active ? <p style={{ color: "#999" }}>Select a request.</p> : (
          <div>
            <h3>{active.method} {active.path}</h3>
            <p style={{ fontSize: 12, color: "#666" }}>
              {new Date(active.receivedAt).toLocaleString()} · from {active.sourceIp ?? "unknown"}
              {active.bodyTruncated && " · body truncated"}
            </p>
            <Block title="Query" obj={active.query} />
            <Block title="Headers" obj={active.headers} />
            <BodyBlock body={active.body} />
          </div>
        )}
      </section>
    </main>
  );
}

function Block({ title, obj }: { title: string; obj: Record<string, unknown> }) {
  return (
    <details open>
      <summary style={{ fontWeight: 600 }}>{title}</summary>
      <pre style={preStyle}>{JSON.stringify(obj, null, 2)}</pre>
    </details>
  );
}

function BodyBlock({ body }: { body: string | null }) {
  const { pretty, isJson } = tryParseJson(body);
  return (
    <details open>
      <summary style={{ fontWeight: 600 }}>Body {isJson && <span style={{ color: "#888" }}>(JSON)</span>}</summary>
      <pre style={preStyle}>{pretty || "(empty)"}</pre>
    </details>
  );
}

const preStyle: React.CSSProperties = {
  background: "#0b1021", color: "#d6e2ff", padding: 12, borderRadius: 8, overflow: "auto",
};
```

- [ ] **Step 3: Manual verification**

With the stack running, create an endpoint on the home page, open its dashboard, then in another terminal:
```bash
curl -X POST "http://localhost:4000/e/<token>/pay?amt=50" \
  -H "Content-Type: application/json" -d '{"amount":5000,"currency":"usd"}'
```
Expected: the request appears at the top of the list **without refreshing**; detail pane shows pretty-printed JSON body, headers, and query `amt=50`.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/app/e
git commit -m "feat: live dashboard with list, detail and json pretty-print"
```

---

## Task 14: End-to-end verification & README

**Files:**
- Create: `README.md`

**Interfaces:** none (verification + docs).

- [ ] **Step 1: Full test suite green**

Run: `pnpm test`
Expected: all API and web tests pass.

- [ ] **Step 2: Manual E2E against the acceptance criteria**

With `make dev-up` and `pnpm dev` running, verify each MVP acceptance criterion:
- F1: home page issues a URL + copy button works; `GET /api/endpoints` (with cookie) lists it.
- F2: `curl` with GET/POST/PUT + JSON and non-JSON bodies are all captured; ingest returns `200 {"ok":true}`; JSON pretty-prints in detail.
- F3: a new `curl` appears live (no refresh) within ~1s.
- F4: create an endpoint, set its `expiresAt` to the past in the DB (`docker compose exec db psql -U whi -d whi -c "update \"Endpoint\" set \"expiresAt\"=now()-interval '1 min' where token='<t>';"`), hit it → `410`; run the sweeper interval (or call `sweepExpired`) → rows gone; dashboard shows "expired".
- NFR: send a >256KB body → stored body is truncated and flagged; POST `/api/endpoints` >10×/min from one IP → `429`.

- [ ] **Step 3: Write `README.md`** documenting: prerequisites (Node 20, pnpm, Docker), `pnpm install`, copy `.env.example`→`.env.development`, `make dev-up`, `pnpm dev`, ports (web 3000 / api 4000), and the request flow.

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: add README with setup and usage"
```

---

## Self-Review Notes (coverage against MVP.md / PRD.md)

- **F1 Issue endpoint** → Tasks 3, 4, 12 (token, create route + session list, home UI). ✔ base62 ≥8, copy button, list.
- **F2 Capture & visualize** → Tasks 5, 6, 7, 13 (storage+truncation, ingest all-methods + 410, read API, list/detail + JSON pretty-print). ✔ method/headers/body/query/time/IP captured; 200 response.
- **F3 Realtime** → Task 8 (SSE hub + stream) + Task 13 (EventSource, auto-reconnect). ✔ p95<1s verified manually; auto-reconnect via EventSource.
- **F4 Auto-expiry** → Task 9 (sweeper + enforcement) + 410 handling in Tasks 6/7/8. ✔ TTL shown in UI (Tasks 12/13), delete on expiry, 410 on access.
- **NFR** → Task 5 (256KB truncation, 100-request rollover), Task 10 (rate limit). ✔
- **Out of scope (v1.1+)**: Forward/Replay, search, accounts, team sharing — intentionally excluded.
- **Known MVP limitation**: the SSE hub is in-process, so realtime works for a single API instance. Multi-instance scale-out (Postgres LISTEN/NOTIFY or Redis pub/sub) is deferred — noted for v1.1.
