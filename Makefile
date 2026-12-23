# MediEase developer commands. Every target is documented in AGENTS.md §4.
# Targets for later milestones are added in the milestone that needs them.

SHELL := /bin/bash
COMPOSE := docker compose

.DEFAULT_GOAL := help

# API tooling runs in a virtualenv at apps/api/.venv and web tooling in
# apps/web/node_modules until both apps are containerised (M0-P5). On Windows run
# make inside WSL with Python 3.12 and Node (apps/web/.nvmrc) installed there.
# Override the Python interpreter with: make install-api PYTHON=...
API_DIR := apps/api
WEB_DIR := apps/web
VENV_BIN := .venv/bin
PYTHON ?= python3.12

# Database tests run against the compose `db` through its localhost port.
# POSTGRES_* come from .env (optional here; env-check guards the targets that need it).
# The URL reaches pytest through the environment, so it is never echoed.
-include .env
TEST_DATABASE_URL ?= postgresql+psycopg://$(POSTGRES_USER):$(POSTGRES_PASSWORD)@localhost:$(POSTGRES_PORT)/$(POSTGRES_DB)
export TEST_DATABASE_URL

# NFR-14: >= 80% on the business core, on top of the >= 90% whole-package gate
# in pyproject.toml. CI runs the same command (.github/workflows/ci.yml).
CORE_COVERAGE := --include='*/mediease_api/domain/*,*/mediease_api/application/*' --fail-under=80

.PHONY: help env-check up down ps logs psql migrate seed import-clinic demo-refresh demo-daily config-check watch alert-test patient-data onboarding-report smoke smoke-live install-api install-web api-venv-check \
	web-deps-check test test-api test-web lint lint-api lint-web typecheck typecheck-api \
	typecheck-web dev-web contract contract-check audit e2e worker dose-data vapid-keys

help: ## List available targets
	@grep -hE '^[a-zA-Z_-]+:.*?## ' $(firstword $(MAKEFILE_LIST)) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-15s\033[0m %s\n", $$1, $$2}'

env-check: ## Fail early if .env is missing
	@test -f .env || { echo "Missing .env — run: cp .env.example .env"; exit 1; }

up: env-check ## Build images and start the stack: db -> migrate -> api -> web
	$(COMPOSE) up -d --wait --build

smoke: ## Check the running stack end to end, incl. least privilege (make up first)
	API_PORT=$(or $(API_PORT),8000) WEB_PORT=$(or $(WEB_PORT),3000) bash scripts/smoke.sh

smoke-live: ## Check a deployed site from outside: URL=https://host [SLUG=clinic-slug] (RUNBOOK §38)
	@test -n "$(URL)" || { echo "usage: make smoke-live URL=https://mediease.duckdns.org [SLUG=...]"; exit 2; }
	bash scripts/smoke-live.sh "$(URL)" "$(SLUG)"

down: ## Stop the local stack (data volume is kept)
	$(COMPOSE) down

migrate: env-check ## Re-run database migrations (make up already runs them)
	$(COMPOSE) run --rm --build migrate

seed: env-check ## Load synthetic demo data (APP_ENV=local only; make up first)
	$(COMPOSE) run --rm --no-deps api python -m mediease_api.delivery.cli.seed

# M9-P1 (spec clinic-import): one clinic from a folder of CSV files, mounted read-only, or the
# bundled demo (DEMO=1). DRY_RUN=1 only checks. In production it asks for the slug (RUNBOOK §37).
import-clinic: env-check ## Import a clinic from CSV files: DIR=/path/to/folder or DEMO=1 [DRY_RUN=1]
	@if [ -z "$(DIR)$(DEMO)" ]; then echo "usage: make import-clinic DIR=/path/to/folder | DEMO=1 [DRY_RUN=1]"; exit 2; fi
	$(COMPOSE) run --rm --no-deps --build $(if $(DIR),-v "$(abspath $(DIR)):/import:ro") api \
		python -m mediease_api.delivery.cli.import_clinic $(if $(DIR),--dir /import,--demo) $(if $(DRY_RUN),--dry-run)

demo-refresh: env-check ## Add today's demo data to the demo clinic: past days, today's queue, the week ahead [DRY_RUN=1] (RUNBOOK 37a)
	$(COMPOSE) run --rm --no-deps --build api python -m mediease_api.delivery.cli.demo_refresh $(if $(DRY_RUN),--dry-run)

demo-daily: env-check ## Show what the nightly demo job would add for the clinics in demo-clinics.txt (writes nothing; RUNBOOK 37b)
	DEMO_LIST="$(or $(DEMO_LIST),$(CURDIR)/demo-clinics.txt)" DEMO_STATE_DIR="$(CURDIR)/.demo-state" DEMO_DRY_RUN=1 bash scripts/demo-daily.sh

config-check: env-check ## Show which real services .env selects, no secrets (LIVE=1 to call them; EMAIL_TO=, WHATSAPP_TO= to send one test)
	$(COMPOSE) run --rm --no-deps --build api python -m mediease_api.delivery.cli.config_check \
		$(if $(LIVE),--live) $(if $(EMAIL_TO),--email-to "$(EMAIL_TO)") $(if $(WHATSAPP_TO),--whatsapp-to "$(WHATSAPP_TO)")

# M9-P2 (RUNBOOK §41): the watch the VM's timer runs every 5 minutes, once, without emailing or
# changing its state; and one test alert to OPS_ALERT_EMAIL.
watch: env-check ## Run the production watch once and show what it finds (sends nothing)
	WATCH_DRY_RUN=1 bash scripts/watch.sh

alert-test: env-check ## Send one test alert to OPS_ALERT_EMAIL (Mailpit locally)
	$(COMPOSE) run --rm --no-deps --build -T api python -m mediease_api.delivery.cli.ops_alert --test

dose-data: env-check ## A patient's dose records on request: ARGS="export <id> --out /exports/<id>.json" or "delete <id> --confirm"
	@mkdir -p .exports && chmod 700 .exports
	$(COMPOSE) run --rm --no-deps -v "$(CURDIR)/.exports:/exports" api python -m mediease_api.delivery.cli.dose_data $(ARGS)

# M9-P3 (RUNBOOK §43): a clinic owner's written request for one patient's data, or its erasure.
patient-data: env-check ## A patient data request: ARGS="export <clinic-slug> <code>" or "erase <clinic-slug> <code>"
	@mkdir -p .exports && chmod 700 .exports
	$(COMPOSE) run --rm --no-deps --build -v "$(CURDIR)/.exports:/exports" api python -m mediease_api.delivery.cli.patient_data $(ARGS)

# M9-P5 (RUNBOOK §44): minutes from the ops wizard's start to each onboarding step (goal G4).
onboarding-report: env-check ## How long a clinic's onboarding took: SLUG=<clinic-slug>
	@test -n "$(SLUG)" || { echo "usage: make onboarding-report SLUG=<clinic-slug>"; exit 2; }
	bash scripts/onboarding-report.sh "$(SLUG)"

vapid-keys: env-check ## Print a new VAPID key pair for web push, to put in .env (nothing is stored; RUNBOOK §36)
	@$(COMPOSE) build --quiet api
	@$(COMPOSE) run --rm --no-deps -T api python -m mediease_api.delivery.cli.vapid_keys

worker: env-check ## Run a job worker in the foreground (make up already runs one; a second is safe)
	$(COMPOSE) run --rm --no-deps worker

ps: ## Show service status and health
	$(COMPOSE) ps

logs: ## Follow logs for all services (SERVICE=db to filter)
	$(COMPOSE) logs -f $(SERVICE)

psql: env-check ## Open a psql shell on the local database
	$(COMPOSE) exec db sh -c 'psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

install-api: ## Create apps/api/.venv and install the API with dev tools
	@command -v $(PYTHON) >/dev/null || { echo "$(PYTHON) not found — install Python 3.12 (see README)"; exit 1; }
	cd $(API_DIR) && { test -x $(VENV_BIN)/python || $(PYTHON) -m venv .venv; } \
		&& $(VENV_BIN)/python -m pip install --upgrade pip \
		&& $(VENV_BIN)/python -m pip install --prefer-binary -e ".[dev]"

install-web: ## Install the web app's exact dependencies from package-lock.json
	@command -v node >/dev/null || { echo "node not found — install Node $$(cat $(WEB_DIR)/.nvmrc) (see README)"; exit 1; }
	cd $(WEB_DIR) && npm ci

api-venv-check:
	@test -x $(API_DIR)/$(VENV_BIN)/python || { echo "Missing $(API_DIR)/.venv — run: make install-api"; exit 1; }

web-deps-check:
	@test -d $(WEB_DIR)/node_modules || { echo "Missing $(WEB_DIR)/node_modules — run: make install-web"; exit 1; }

test: test-api test-web ## Run all test suites

test-api: env-check api-venv-check ## Run the API tests with both coverage gates (needs the db: make up)
	cd $(API_DIR) && $(VENV_BIN)/pytest -q --cov && $(VENV_BIN)/coverage report $(CORE_COVERAGE)

test-web: web-deps-check ## Run the web test suite (Vitest)
	cd $(WEB_DIR) && npm test -- --run

lint: lint-api lint-web ## Lint API (ruff, layer boundaries) and web (ESLint)

lint-api: api-venv-check
	cd $(API_DIR) && $(VENV_BIN)/ruff check . && $(VENV_BIN)/ruff format --check . && $(VENV_BIN)/lint-imports

lint-web: web-deps-check
	cd $(WEB_DIR) && npm run -s lint

typecheck: typecheck-api typecheck-web ## Type-check API (mypy) and web (tsc)

typecheck-api: api-venv-check
	cd $(API_DIR) && $(VENV_BIN)/mypy

typecheck-web: web-deps-check
	cd $(WEB_DIR) && npm run -s typecheck

# Browser journeys (docs/TESTING.md §3) in the official Playwright image, on the compose network,
# so no browser is installed on the host. The tag must equal @playwright/test in apps/web/package.json.
E2E_IMAGE := mcr.microsoft.com/playwright:v1.64.1-noble

e2e: web-deps-check ## Browser journeys (Playwright) against the running stack (make up && make seed first)
	docker run --rm --network mediease_default --ipc=host --user "$$(id -u):$$(id -g)" -e HOME=/tmp -e CI \
		-e E2E_BASE_URL=http://web:3000 -v "$(CURDIR)/$(WEB_DIR):/work" -w /work $(E2E_IMAGE) \
		npx --no-install playwright test -c e2e

dev-web: web-deps-check ## Run the web app on :3000 against the API on localhost (make up first)
	cd $(WEB_DIR) && API_INTERNAL_URL=http://localhost:$(or $(API_PORT),8000) npm run dev

contract: web-deps-check ## Regenerate web API types from contracts/openapi.yaml (ADR-0008)
	cd $(WEB_DIR) && npm run -s gen:api

contract-check: web-deps-check ## Fail if the committed web API types are out of date
	cd $(WEB_DIR) && npm run -s gen:api:check

# Issue #96: pillow CVE-2026-137940 has no fixed release yet (13.0.0 is the latest), so the
# advisory is ignored here and in .github/workflows/ci.yml — time-boxed. Remove both when a
# patched Pillow ships (docs/SECURITY_AND_COMPLIANCE.md). Keep the two pip-audit calls in sync.
audit: api-venv-check web-deps-check ## Check API and web dependencies for known vulnerabilities
	cd $(API_DIR) && $(VENV_BIN)/pip-audit --skip-editable --ignore-vuln CVE-2026-137940
	cd $(WEB_DIR) && npm audit --omit=dev --audit-level=high
	-cd $(WEB_DIR) && npm audit --audit-level=high
