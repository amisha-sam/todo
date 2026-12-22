.PHONY: dev test start up down logs build-multiarch push-multiarch

PLATFORMS ?= linux/amd64,linux/arm64
IMAGE_PREFIX ?= todo
IMAGE_TAG ?= latest
DOCKERHUB_USER ?= amisha3787

## Run backend + frontend locally (zero installs, requires Node >= 22.5)
dev:
	node --disable-warning=ExperimentalWarning --watch backend/src/server.js

## Start locally without watch mode
start:
	node --disable-warning=ExperimentalWarning backend/src/server.js

## Run backend API integration tests
test:
	node --disable-warning=ExperimentalWarning --test backend/tests/api.test.js

## Build images and start full 3-layer stack in Docker Compose
up:
	docker compose up --build -d

## Stop Docker Compose stack (preserves todo-data volume)
down:
	docker compose down

## Tail container logs
logs:
	docker compose logs -f

## Build multi-architecture container images locally (amd64 + arm64)
build-multiarch:
	docker buildx build --platform $(PLATFORMS) -f backend/Dockerfile -t $(IMAGE_PREFIX)-backend:$(IMAGE_TAG) .
	docker buildx build --platform $(PLATFORMS) -f frontend/Dockerfile -t $(IMAGE_PREFIX)-frontend:$(IMAGE_TAG) .

## Build and push multi-architecture images to Docker Hub
## Usage: make push-multiarch DOCKERHUB_USER=<your-username> [IMAGE_TAG=latest]
push-multiarch:
	@test -n "$(DOCKERHUB_USER)" || (echo "Error: set DOCKERHUB_USER=<your-dockerhub-username>" && exit 1)
	docker buildx build --platform $(PLATFORMS) -f backend/Dockerfile -t $(DOCKERHUB_USER)/todo-backend:$(IMAGE_TAG) --push .
	docker buildx build --platform $(PLATFORMS) -f frontend/Dockerfile -t $(DOCKERHUB_USER)/todo-frontend:$(IMAGE_TAG) --push .
