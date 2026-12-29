ROOT := $(dir $(abspath $(lastword $(MAKEFILE_LIST))))

.DEFAULT_GOAL := dev
.PHONY: dev backend frontend

dev:
	@python3 "$(ROOT)scripts/dev.py"

backend:
	cd "$(ROOT)backend" && uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

frontend:
	pnpm --dir "$(ROOT)frontend" dev --port 5173 --strictPort
