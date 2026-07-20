# WebhookInbox

WebhookInbox issues disposable, unguessable inbox URLs so you can point any webhook or HTTP client at them and watch the incoming requests arrive live. Every request — method, headers, query string, and raw body — is captured and streamed to the dashboard in real time, then auto-expires after a set TTL.

## Prerequisites

- Node 20 (`>=20 <21`)
- pnpm 10 (`packageManager: pnpm@10.34.3`)
- Docker (for the Postgres dev database)

## Setup

```bash
pnpm install
cp .env.example .env.development
```

Fill in `.env.development` with the dev values:

```
DATABASE_URL=postgresql://whi:whi@localhost:5432/whi?schema=public
API_PORT=4000
PUBLIC_BASE_URL=http://localhost:4000
WEB_ORIGIN=http://localhost:3000
ENDPOINT_TTL_HOURS=48
```

There are two ways to run the stack locally:

### 1. Local development (DB in Docker, apps on the host)

`docker-compose.dev.yml` brings up Postgres only; `web`/`api` run on the host with hot reload.

```bash
make dev-up
```

This brings up `whi-dev-db` on `localhost:5432`, runs Prisma migrations (`db:migrate`, loading `.env.development`), then starts both apps with `pnpm -r --parallel dev`. Ctrl-C to stop the apps, then `make dev-down` to stop the DB container (`make dev-reset` to also drop its data).

### 2. Full Docker stack (postgres + api + web all containerized)

`docker-compose.yml` builds the root `Dockerfile`'s `api`/`web` targets and runs everything in containers — no host Node process, no `.env.development` needed.

```bash
make prod-up
```

Migrations run automatically on API container startup (`prisma migrate deploy` before `node dist/index.js`). Open `http://localhost:3000` in the browser. `NEXT_PUBLIC_API_BASE` is baked into the `web` image at build time (`http://localhost:4000`, since the browser talks to the API via its published host port, not the internal Docker network). `make prod-down` to stop; `make prod-logs` / `make prod-ps` to inspect.

## Ports

- Web (Next.js dashboard): `http://localhost:3000`
- API (Fastify): `http://localhost:4000`

## Request flow

1. Visit `http://localhost:3000` and issue a new inbox — you get a unique token and a capture URL like `http://localhost:4000/e/<token>`.
2. Point your webhook, curl command, or any HTTP client at that URL. Every method (GET/POST/PUT/...) is accepted and returns `200 {"ok":true}`.
3. Open the live dashboard at `http://localhost:3000/e/<token>` (or query the API directly) to watch requests appear in real time over SSE, with full method/headers/query/body detail and JSON pretty-printing.
4. Data is also available headlessly via `GET /api/endpoints/:token/requests` (list) and `GET /api/endpoints/:token/stream` (SSE). The endpoint and its captured requests are auto-deleted after `ENDPOINT_TTL_HOURS`; accessing an expired endpoint returns `410`.

## Testing

```bash
pnpm test        # runs @whi/api and @whi/web test suites
```

## Notes on TypeScript versions

`apps/web` intentionally pins `typescript: ^6.0.3` because the current Next.js tooling is not yet compatible with TypeScript 7. `apps/api` uses `typescript: ^7.0.2`. Do not "fix" this mismatch by unifying versions across the workspace — it's deliberate.

`apps/web/next-env.d.ts` is generated automatically by `next dev` / `next build` and is gitignored. On a fresh clone, run a build (`pnpm --filter @whi/web exec next build`) or start `next dev` once before running a bare `tsc` against `apps/web`, otherwise type-checking will fail due to the missing generated file.

## Deployment notes (post-MVP)

- `trustProxy: true` is currently unconditional in the API server config. Before deploying off localhost, env-gate it or set it to a specific hop count — otherwise a spoofed `X-Forwarded-For` header can bypass the create-endpoint rate limit and forge `sourceIp` on captured requests.
- The `owner_session` cookie is set with `SameSite=Lax` and no `Secure` flag, which is fine for local HTTP dev. Cross-registrable-domain production deployments (e.g. web app and API on different domains) need `SameSite=None; Secure` instead.
- Only endpoint creation is rate-limited. Ingest (`/e/:token`) has no rate limit — this is an accepted gap for the MVP, not an oversight.
