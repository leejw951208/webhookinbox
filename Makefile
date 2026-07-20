# 로컬 실행 명령 모음.
# 개발 구성: DB 는 도커(docker-compose.dev.yml), web·API 는 호스트에서 직접 실행(.env.development 로 구동).
# 전체 도커 구성: docker-compose.yml (postgres+api+web 전부 컨테이너).
# 명명 규칙: 개발 환경 타깃은 dev-, 전체 도커 스택 타깃은 prod- 프리픽스. 검증(test/build/clean)은 환경 무관.
.PHONY: help dev-up dev-down dev-reset dev-stop dev-down-db dev-reset-db dev-migrate dev-generate test build clean prod-up prod-up-api prod-up-web prod-down prod-logs prod-ps

DEV_COMPOSE  := docker compose -f docker-compose.dev.yml
PROD_COMPOSE := docker compose -f docker-compose.yml

help:
	@echo "개발 환경 명령 (DB 도커 + web·API 호스트):"
	@echo "  make dev-up        DB(도커) 기동 + 마이그레이션 후 web·API(호스트) 동시 실행"
	@echo "  make dev-down      web·API 종료 + 개발 DB 종료 (데이터 유지)"
	@echo "  make dev-reset     web·API 종료 + 개발 DB 종료 + 데이터 삭제"
	@echo ""
	@echo "  make dev-stop      web·API(호스트) 개발 서버만 종료 (DB 유지)"
	@echo "  make dev-down-db   개발 DB 컨테이너만 종료 (데이터 유지)"
	@echo "  make dev-reset-db  개발 DB 컨테이너만 종료 + 데이터 삭제"
	@echo "  make dev-migrate   Prisma 마이그레이션 적용 (DB 자동 기동)"
	@echo "  make dev-generate  Prisma Client 재생성 (schema 변경 후)"
	@echo ""
	@echo "  make test          전체 테스트"
	@echo "  make build         전체 빌드"
	@echo "  make clean         node_modules / 빌드 산출물 제거"
	@echo ""
	@echo "전체 도커 스택 명령 (postgres+api+web 전부 컨테이너):"
	@echo "  make prod-up       빌드 + 기동 (브라우저 → http://localhost:3000)"
	@echo "  make prod-up-api   api 만 재빌드·재기동"
	@echo "  make prod-up-web   web 만 재빌드·재기동"
	@echo "  make prod-down     종료 (데이터 유지)"
	@echo "  make prod-logs     로그 추적"
	@echo "  make prod-ps       서비스 상태"

# ── 개발 DB (도커) ──────────────────────────────────────
dev-down-db:
	$(DEV_COMPOSE) down

dev-reset-db:
	$(DEV_COMPOSE) down -v

# ── Prisma ─────────────────────────────────────────────
dev-migrate:
	$(DEV_COMPOSE) up -d --wait
	pnpm --filter @whi/api db:migrate

dev-generate:
	pnpm --filter @whi/api db:generate

# ── 앱 (호스트) ────────────────────────────────────────
# DB(도커) 기동(헬스체크 통과 대기) → 마이그레이션 적용(deploy) → web·API 병렬 실행.
dev-up:
	$(DEV_COMPOSE) up -d --wait
	pnpm --filter @whi/api db:deploy
	pnpm -r --parallel dev

# ── 종료 ───────────────────────────────────────────────
# 호스트에서 떠 있는 web(:3000)·API(:4000) 개발 서버를 포트 점유 프로세스 기준으로 종료한다.
# 프로세스가 없어도 실패하지 않는다.
dev-stop:
	@echo "▶ web·API 개발 서버 종료"
	@pids="$$(lsof -ti tcp:3000 2>/dev/null; lsof -ti tcp:4000 2>/dev/null)"; \
		if [ -n "$$pids" ]; then kill $$pids 2>/dev/null || true; else echo "  (실행 중인 개발 서버 없음)"; fi

# 서비스(web·API) + DB 를 함께 내린다. DB 데이터는 유지.
dev-down: dev-stop dev-down-db

# 서비스(web·API) + DB 를 함께 내리고 DB 데이터까지 삭제.
dev-reset: dev-stop dev-reset-db

# ── 검증 ───────────────────────────────────────────────
test:
	pnpm -r test

build:
	pnpm -r build

clean:
	rm -rf node_modules apps/*/node_modules apps/*/dist apps/web/.next

# ── 전체 도커 스택 ───────────────────────────────────────
prod-up:
	$(PROD_COMPOSE) up -d --build

prod-up-api:
	$(PROD_COMPOSE) up -d --build api

prod-up-web:
	$(PROD_COMPOSE) up -d --build web

prod-down:
	$(PROD_COMPOSE) down

prod-logs:
	$(PROD_COMPOSE) logs -f

prod-ps:
	$(PROD_COMPOSE) ps
