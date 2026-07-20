# 로컬 실행 명령 모음.
# 개발 구성: DB 는 도커(docker-compose.dev.yml), web·API 는 호스트에서 직접 실행(.env.development 로 구동).
# 전체 도커 구성: docker-compose.yml (postgres+api+web 전부 컨테이너).
# 명명 규칙: 개발 환경 타깃은 dev-, 전체 도커 스택 타깃은 prod- 프리픽스.
.PHONY: help dev-up dev-down dev-reset dev-migrate prod-up prod-down prod-logs prod-ps

DEV_COMPOSE  := docker compose -f docker-compose.dev.yml
PROD_COMPOSE := docker compose -f docker-compose.yml

help:
	@echo "개발 환경 명령 (DB 도커 + web·API 호스트):"
	@echo "  make dev-up       DB(도커) 기동 + 마이그레이션 후 web·API(호스트) 동시 실행"
	@echo "  make dev-down     개발 DB 컨테이너 종료 (데이터 유지)"
	@echo "  make dev-reset    개발 DB 컨테이너 종료 + 데이터 삭제"
	@echo "  make dev-migrate  DB(도커) 기동 + Prisma 마이그레이션만 적용"
	@echo ""
	@echo "전체 도커 스택 명령 (postgres+api+web 전부 컨테이너):"
	@echo "  make prod-up      빌드 + 기동 (브라우저 → http://localhost:3000)"
	@echo "  make prod-down    종료 (데이터 유지)"
	@echo "  make prod-logs    로그 추적"
	@echo "  make prod-ps      서비스 상태"

# ── 개발 (DB 도커 + web·API 호스트) ─────────────────────
dev-up:
	$(DEV_COMPOSE) up -d --wait
	pnpm --filter @whi/api db:migrate
	pnpm -r --parallel dev

dev-down:
	$(DEV_COMPOSE) down

dev-reset:
	$(DEV_COMPOSE) down -v

dev-migrate:
	$(DEV_COMPOSE) up -d --wait
	pnpm --filter @whi/api db:migrate

# ── 전체 도커 스택 ───────────────────────────────────────
prod-up:
	$(PROD_COMPOSE) up -d --build

prod-down:
	$(PROD_COMPOSE) down

prod-logs:
	$(PROD_COMPOSE) logs -f

prod-ps:
	$(PROD_COMPOSE) ps
