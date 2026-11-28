# Project Structure

!!! success "Decided — monorepo"
    See [ADR-001](../decisions.md#adr-001-monorepo). This page maps the target
    repository. Items marked :construction: are not implemented yet. Local/CI
    scaffolding belongs to [Sprint 1](../roadmap/sprint-1.md); production
    deployment files belong to [Sprint 4](../roadmap/sprint-4.md).

## Current foundation

The directory skeleton from #6 exists:

- `backend/app/` and its `core`, `models`, `schemas`, `routers`, and `services`
  packages have empty `__init__.py` files.
- `backend/tests/` and `backend/scripts/` have `.gitkeep` placeholders.
- `backend/pyproject.toml` declares Python 3.13, runtime and development
  dependencies, plus Ruff, Black, and pytest configuration. `backend/uv.lock`
  locks the complete environment.
- `backend/app/core/config.py` loads typed settings from environment variables
  or `.env`; `backend/.env.example` documents every local value.
- `frontend/css/`, `frontend/js/`, and `frontend/icons/` have `.gitkeep` placeholders.
- `infra/docker-compose.dev.yml` runs local PostgreSQL 16 with a health check,
  localhost-only port, and persistent named volume.
- Root `compose.yaml` imports that configuration for short development commands,
  preserving the same project name and database volume.
- `infra/README.md` documents startup, connection, stop, and destructive reset.

The layout below is the **target**, not an inventory of implemented modules.
The FastAPI application factory, health endpoint, settings, database sessions,
SQLAlchemy models, Alembic baseline, production backend image, and backend CI
workflow are ready.
Feature routes, booking UI, and production Compose are still later tickets.
The frontend shell, local CORS middleware, and `dev-up` launcher are ready.

## Repository layout

```
tzamot/
├── .github/
│   ├── workflows/
│   │   ├── ci.yml                  ✅ lint · format · migrate · seed · test · docker build
│   │   ├── deploy.yml              🚧 Sprint 4: image → GHCR → approval → SSH
│   │   └── docs.yml                ✅ build + publish this site
│   ├── ISSUE_TEMPLATE/            story.yml · task.yml · bug.yml
│   └── PULL_REQUEST_TEMPLATE.md
│
├── backend/                        basic FastAPI app and dependencies ready
│   ├── app/
│   │   ├── main.py                 ✅ FastAPI app factory and router registration
│   │   ├── core/
│   │   │   ├── config.py           ✅ typed settings from environment variables
│   │   │   ├── errors.py           ✅ correlated HTTP 500 errors and tracebacks
│   │   │   ├── logging.py          ✅ console logging and request ID middleware
│   │   │   └── db.py               ✅ Engine, session factory, get_db dependency
│   │   ├── models/                 ✅ base · service · weekly_hours · availability_day · availability · appointment
│   │   ├── schemas/                Pydantic request/response models
│   │   ├── routers/                health ready; feature routers planned
│   │   └── services/               Use-cases: slots.py (algorithm) · booking.py · cancellation.py
│   ├── alembic/                    ✅ env.py + versions/ (baseline schema)
│   ├── alembic.ini                 ✅ points script location; URL from Settings
│   ├── scripts/
│   │   └── seed_test_db.py
│   ├── tests/
│   │   ├── conftest.py             DB session fixture, frozen clock
│   │   └── test_*.py
│   ├── Dockerfile                  ✅ Python 3.13 non-root production image
│   ├── .dockerignore               ✅ excludes local, test, and secret files
│   ├── pyproject.toml              deps + [tool.ruff] [tool.black] [tool.pytest]
│   ├── uv.lock                     locked versions — commit it
│   ├── .pre-commit-config.yaml     ✅ optional Ruff + Black Git hooks (#26)
│   └── .env.example                ✅ every config key with local defaults
│
├── frontend/                       static shell ready; booking UI planned
│   ├── index.html                  ✅ Client booking flow (services → date → slots → form)
│   ├── admin.html                  ✅ unlisted mobile shell (services / hours / schedule / settings)
│   ├── css/
│   │   ├── base.css                ✅ system font stack, mobile-first base
│   │   └── admin.css               ✅ admin header, panels, bottom nav
│   ├── js/
│   │   ├── config.js               ✅ API base URL by hostname
│   │   ├── api.js                  ✅ fetch wrapper, errors, loading hook
│   │   ├── admin.js                ✅ panel nav + admin token ping
│   │   ├── admin-services.js       ✅ list / add / edit / disable services
│   │   ├── admin-availability.js   ✅ week view, windows, day off, confirm
│   │   ├── admin-schedule.js       ✅ day/week schedule shell (empty until Sprint 3)
│   │   ├── strings.js              Hebrew UI copy
│   │   └── booking.js              client flow
│   ├── icons/
│   ├── manifest.json
│   └── sw.js                       service worker
│
├── infra/                          local Postgres Compose ready; production planned
│   ├── docker-compose.dev.yml      local: postgres only
│   ├── docker-compose.prod.yml     Sprint 4: VPS, caddy + api + db
│   ├── Caddyfile                   Sprint 4
│   └── README.md                   local database runbook; production comes later
│
├── compose.yaml                    default development entry point; imports infra/
├── dev-up.cmd / dev-up.ps1         ✅ Windows local stack launcher
├── dev-up.sh                       ✅ macOS/Linux local stack launcher
├── justfile                        ✅ optional wrappers (`just up`, `just down`)
├── docs/                           ✅ this site
├── mkdocs.yml                      ✅
├── .gitignore                      ✅
└── README.md                       ✅
```


## Conventions

| Rule | Detail |
|---|---|
| **One image, one `backend/`** | `backend/Dockerfile` is the only image we build. Its build context is `backend/`. |
| **`infra/` owns runtime** | Compose files, Caddyfile, and the provisioning runbook. Nothing in `infra/` is imported by Python. |
| **Default Compose is development** | Root `compose.yaml` references the infra configuration. Production will use its explicit Sprint 4 file, never the default development entry point. |
| **Frontend has no build step** | Plain files; Cloudflare Pages serves `frontend/` as-is. |
| **Commit `uv.lock`** | It is what makes local, CI, and Docker installs identical. |
| **Commit `.env.example`, never `.env`** | Enforced by `.gitignore`. |
| **Do not require a skipped workflow** | Docs uses path filters, so it is not required. The `backend` check has no path filter and is required on `main`; see [CI pipeline](ci-pipeline.md). Production deploy is deferred to Sprint 4. |

## Everyday commands (from the repo root)

| Task | Command |
|---|---|
| Start local DB | `docker compose up -d --wait` |
| Stop local DB, keeping data | `docker compose down` |
| Install backend deps | `cd backend && uv sync` |
| Run API | `cd backend && uv run uvicorn app.main:app --reload` |
| Migrate | `cd backend && uv run alembic upgrade head` |
| Seed | `cd backend && uv run python -m scripts.seed_test_db` |
| Test | `cd backend && uv run pytest` |
| Lint / format | `cd backend && uv run ruff check . && uv run black --check .` |
| Serve frontend | `cd frontend && python -m http.server 5500` (or Live Server) |
| Start full local stack | `.\dev-up.cmd` / `./dev-up.sh` (optional `--seed`) |
| Serve docs | `mkdocs serve` |

## Monorepo vs. multi-repo (for the record)

| | Monorepo (chosen) | Separate repos |
|---|---|---|
| PRs touching API + UI | One PR, one review | Two PRs, coordinate merges |
| CI | Path filters | Naturally separate |
| Cloudflare Pages | Root directory `frontend/` | Repo root |
| Issue tracking | One board | Two boards |
| Onboarding | One clone | Two clones |
