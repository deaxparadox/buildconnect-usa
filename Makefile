.PHONY: help dev-up dev-down dev-logs prod-up prod-down prod-logs prod-build

help:
	@echo "Dev  (hot reload, http://localhost:5173):"
	@echo "  make dev-up      build + start the dev container"
	@echo "  make dev-down    stop and remove it"
	@echo "  make dev-logs    follow its logs"
	@echo ""
	@echo "Prod (built image, http://localhost:3000):"
	@echo "  make prod-build  build the prod image only"
	@echo "  make prod-up     build + start the prod container"
	@echo "  make prod-down   stop and remove it"
	@echo "  make prod-logs   follow its logs"

dev-up:
	docker compose -f docker-compose.dev.yml up -d --build

dev-down:
	docker compose -f docker-compose.dev.yml down

dev-logs:
	docker compose -f docker-compose.dev.yml logs -f

prod-build:
	docker compose -f docker-compose.prod.yml build

prod-up:
	docker compose -f docker-compose.prod.yml up -d --build

prod-down:
	docker compose -f docker-compose.prod.yml down

prod-logs:
	docker compose -f docker-compose.prod.yml logs -f
