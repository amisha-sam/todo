# ToDo — Simple Multi-Architecture Task Manager

A lightweight, zero-dependency full-stack ToDo app with a clean separation between **frontend**, **backend**, and **database**, built to run identically on **local Node.js**, **Docker Compose**, and **multi-arch containers (`linux/amd64` & `linux/arm64`)**.

## Architecture

```
Browser
  │
  ▼
Frontend (frontend/)      HTML · CSS · Vanilla ES Modules
  │  (Nginx reverse proxy in Docker / served by Node in local dev)
  ▼  /api/*
Backend  (backend/)       Node.js 22 native HTTP REST API (zero npm deps)
  │  (parameterized SQL, WAL mode)
  ▼
Database (db/schema.sql)  SQLite via Node built-in node:sqlite (todo-data volume)
```

- **Frontend (`frontend/`)**: No build step, responsive light/dark UI, inline editing, priorities, due dates (with overdue/today badges), search, filters, sorting, and keyboard shortcuts (`N` new task, `/` search, `Esc` cancel).
- **Backend (`backend/`)**: RESTful JSON API with input validation, security headers, CORS option, `/api/health` readiness endpoint, and graceful shutdown.
- **Database (`db/schema.sql`)**: Single source of truth for the `todos` table and indexes (`completed`, `priority`, `due_date`, `created_at`). WAL mode and `busy_timeout` are enabled on open. Swapping to Postgres or another DB only requires replacing `backend/src/db.js`.
- **Multi-architecture**: Both Dockerfiles use official multi-arch Alpine bases (`node:22-alpine` and `nginx:1.27-alpine`) with zero native addon builds, so they build cleanly for both `linux/amd64` and `linux/arm64`.

## Quickstart (Local, Zero Installs)

Requires **Node.js ≥ 22.5** (tested on Node 22.18).

```bash
make start
# or directly:
node --disable-warning=ExperimentalWarning backend/src/server.js
```

Open **http://localhost:3000**. Data is persisted to `data/todo.db`.

## Run with Docker Compose (3-Layer Stack)

```bash
docker compose up --build -d
```

Open **http://localhost:8088** (`FRONTEND_PORT` in `.env` overrides the port). SQLite data persists in the named `todo-data` volume.

```bash
docker compose logs -f
docker compose down          # keeps todo-data volume
```

## Multi-Architecture Build (`amd64` + `arm64`)

Ensure a buildx builder is available (`docker buildx create --use` if needed), then:

```bash
make build-multiarch
```

To build and push both multi-arch images to Docker Hub:

```bash
docker login
make push-multiarch DOCKERHUB_USER=amisha3787 IMAGE_TAG=latest
```

(Or directly with `docker buildx build --push` for any registry:)

```bash
docker buildx build --platform linux/amd64,linux/arm64 -f backend/Dockerfile  -t amisha3787/todo-backend:latest  --push .
docker buildx build --platform linux/amd64,linux/arm64 -f frontend/Dockerfile -t amisha3787/todo-frontend:latest --push .
```

## REST API

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/health` | Readiness check (`status`, `db`, `counts`, `uptimeSec`) |
| `GET` | `/api/todos` | List todos (`?status=all\|active\|completed&priority=all\|high\|medium\|low&q=...&sort=created\|priority\|due`) |
| `GET` | `/api/todos/:id` | Fetch a single todo |
| `POST` | `/api/todos` | Create a todo (`{ title, notes?, priority?, dueDate? }`) |
| `PATCH` | `/api/todos/:id` | Update any subset of `{ title, notes, completed, priority, dueDate }` |
| `DELETE` | `/api/todos/:id` | Delete a single todo (`204 No Content`) |
| `DELETE` | `/api/todos?status=completed` | Clear all completed todos |

## Tests

```bash
make test
```

Runs the built-in `node:test` integration suite against an isolated temporary SQLite database.

## Environment Variables

See [`.env.example`](.env.example) for `PORT`, `HOST`, `DB_PATH`, `SERVE_FRONTEND`, `ALLOWED_ORIGIN`, and `FRONTEND_PORT`.
