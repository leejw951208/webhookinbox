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
