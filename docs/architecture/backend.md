# Backend

The backend is a Python **FastAPI** application that owns all business logic. The frontend is deliberately thin — if a rule matters, it is enforced here.

## Stack

| Concern | Tool | Notes |
|---|---|---|
| Web framework | **FastAPI** | Async, type-hinted, auto-generated OpenAPI docs at `/docs` |
| Runtime | **Python 3.13** | Same version on laptops, CI, and the `python:3.13-slim` image — [ADR-002](../decisions.md#adr-002-python-313) |
| Dependencies | **uv** + `pyproject.toml` + `uv.lock` | `uv sync` installs identical versions everywhere — [ADR-004](../decisions.md#adr-004-uv-pyprojecttoml-for-dependencies) |
| ASGI server | **uvicorn** | `uv run uvicorn app.main:app --reload` locally; no `--reload` in containers |
| ORM | **SQLAlchemy** | Declarative models for `services`, `availability`, `appointments` |
| Migrations | **Alembic** | Every schema change is a migration. `alembic upgrade head` runs in CI and on deploy. |
| Validation | **Pydantic** | Request/response schemas (comes with FastAPI) |
| Database | **PostgreSQL** | Via Docker everywhere |
| Logging | stdlib `logging` | One structured stdout/stderr pipeline — [ADR-010](../decisions.md#adr-010-standard-library-logging) |
| Lint / format | **Ruff** · **Black** | Enforced in CI — see [Coding standards](../development/coding-standards.md) |
| Tests | **pytest** | Integration tests against a seeded PostgreSQL |

## Responsibilities

```mermaid
flowchart TB
    subgraph API["FastAPI application"]
        R["Routers<br/>services · availability · slots · appointments"]
        S["Services / use-cases<br/>slot calculation · booking · cancellation rules"]
        M["SQLAlchemy models<br/>Service · Availability · Appointment"]
        L["Logging middleware<br/>request id · timing · errors"]
    end
    R --> S --> M
    L -.-> R
    M --> DB[("PostgreSQL")]
```

| Layer | Owns |
|---|---|
| **Routers** | HTTP concerns: paths, status codes, Pydantic schemas, auth for admin routes |
| **Services / use-cases** | The business rules: [dynamic time blocking](../product/business-rules.md#dynamic-time-blocking), [24-hour cancellation](../product/business-rules.md#24-hour-cancellation-rule), service lifecycle |
| **Models** | Tables, relationships, constraints — see [Data model](data-model.md) |
| **Logging middleware** | Correlation id per request, duration, unhandled exception capture with stack trace |

## Application entry point

`app.main.create_app()` builds an isolated FastAPI application from validated
settings. Uvicorn uses the module-level `app` created by that factory:

```powershell
uv run uvicorn app.main:app --reload
```

`GET /health` returns the process status, configured environment, and a live
database check (`SELECT 1`). When the database answers, the response is:

```json
{"status": "ok", "env": "local", "database": "ok"}
```

When the database is unreachable, the API returns HTTP 503 with
`"status": "error"` and `"database": "error"`.

`app/core/db.py` builds the SQLAlchemy engine from `DATABASE_URL`. Engine SQL
echo is enabled only when `LOG_LEVEL=DEBUG`. FastAPI routes take a request-scoped
session through the `get_db` dependency, which always closes the session.

Swagger at `/docs`, ReDoc at `/redoc`, and the OpenAPI document are available
in local and CI environments. All three are disabled in production.

Startup configures the shared console logger using `LOG_LEVEL`. HTTP middleware
returns a generated `X-Request-ID` and logs status and elapsed time for every
request. Application logs share that ID automatically; see
[Request logging](../development/logging.md#request-logging). Full exception
tracebacks and JSON error handling use the global handler in `app/core/errors.py`.
Unexpected HTTP failures return 500 with `detail` and `request_id`; normal HTTP
and validation errors keep their existing 4xx responses. See
[Unexpected errors](../development/logging.md#unexpected-errors) for response
format and already-started response limits.

`CORSMiddleware` reads `settings.cors_origins` (`CORS_ORIGINS`). Local defaults
are `http://127.0.0.1:5500` and `http://localhost:5500`, so the static shell can
call the API from Live Server or `python -m http.server`.

## API surface (MVP)

The exact paths are finalised during Sprints 2–3. The resources are fixed:

=== "Admin probe"

    | Method | Path | Who | Purpose |
    |---|---|---|---|
    | `GET` | `/admin/ping` | admin | Auth check; returns `{"status":"ok"}` |

=== "Services"

    | Method | Path | Who | Purpose |
    |---|---|---|---|
    | `GET` | `/services` | client, admin | List **active** services |
    | `POST` | `/admin/services` | admin | Create a service |
    | `PATCH` | `/admin/services/{id}` | admin | Edit name / price / duration / active |

=== "Availability"

    | Method | Path | Who | Purpose |
    |---|---|---|---|
    | `GET` | `/admin/availability?from=&to=` | admin | Windows in a date range |
    | `POST` | `/admin/availability` | admin | Add a window (date, start, end) |
    | `DELETE` | `/admin/availability/{id}` | admin | Remove a window (block time) |
    | `POST` | `/admin/availability/generate` | admin | Copy `weekly_hours` onto upcoming dates (skips confirmed days; default 2 weeks) |
    | `POST` | `/admin/availability/weeks/confirm` | admin | Mark a Sunday–Saturday week confirmed; windows unchanged |
    | `PUT` | `/admin/availability/days/{date}` | admin | Replace that day's windows (empty = day off) and set confirmed |

=== "Slots"

    | Method | Path | Who | Purpose |
    |---|---|---|---|
    | `GET` | `/slots?service_id=&date=` | client, admin | Sorted `["HH:MM", …]` start times — [Booking algorithm](booking-algorithm.md). Missing/disabled service → **404**. Past dates → `[]`. |

=== "Appointments"

    | Method | Path | Who | Purpose |
    |---|---|---|---|
    | `POST` | `/appointments` | client, admin | Book (re-validates slot in a transaction). Body: `service_id`, `starts_at` (tz-aware), `client_first_name`, `client_last_name`, `client_phone` (Israeli mobile `05XXXXXXXX`). Names are trimmed; blank first or last name → **422**. Response includes `client_first_name`, `client_last_name`, and display `client_name` (`"{first} {last}"`). Invalid phone → **422**. Conflict → **409** `{"detail":"…","code":"slot_taken"}`. After [ADR-014](../decisions.md#adr-014-hybrid-client-cancellation-lookup) / `#136`, the `201` body also returns `cancel_token` once. |
    | `GET` | `/appointments/lookup?token=` | client | `#136`: look up one appointment by cancel token. Minimal summary; no phone. Unknown token → **404** `not_found`. |
    | `POST` | `/appointments/lookup` | client | `#136`: fallback lookup. Body: `client_phone` + `client_last_name`. Returns upcoming booked matches for that pair only. |
    | `DELETE` | `/appointments/{id}` | client | `#136`: soft-cancel when `now <= starts_at - 24h` (Asia/Jerusalem). Auth: `X-Cancel-Token` **or** JSON `{client_phone, client_last_name}`. Success **204**. Too late **409** `cancellation_too_late`. Logs `appointment.cancelled` / `cancellation.refused`. See [ADR-014](../decisions.md#adr-014-hybrid-client-cancellation-lookup). |
    | `GET` | `/admin/appointments?from=&to=` | admin | Booked appointments whose start falls on local days in range (includes `service_name`, `client_first_name`, `client_last_name`, and display `client_name`) |
    | `DELETE` | `/admin/appointments/{id}` | admin | Soft-cancel — no 24h restriction; logs `appointment.cancelled_by_admin` |

!!! note "Admin authentication"
    Every `/admin/*` route requires `Authorization: Bearer <ADMIN_TOKEN>`.
    Missing or wrong tokens return **401**. Decision:
    [ADR-011](../decisions.md#adr-011-static-admin_token-bearer-auth).
    `GET /admin/ping` is a minimal protected probe used by tests and the admin UI.

## Configuration

All configuration comes from **environment variables** (12-factor). Never hard-code secrets.

| Variable | Example | Purpose |
|---|---|---|
| `DATABASE_URL` | `postgresql+psycopg://tzamot:***@db:5432/tzamot` | SQLAlchemy connection string |
| `ENV` | `local` · `ci` · `staging` · `production` | Toggles log verbosity, docs exposure |
| `LOG_LEVEL` | `DEBUG` · `INFO` | See [Logging](../development/logging.md) |
| `CORS_ORIGINS` | `https://tzamot.co.il` | Allowed frontend origins |
| `TZ` | `Asia/Jerusalem` | Business timezone |
| `ADMIN_TOKEN` | *secret* | Bearer token required on every `/admin/*` route |
| `SLOT_STEP_MINUTES` | `15` | Candidate start-time step for `/slots` ([ADR-013](../decisions.md#adr-013-slot-step-of-15-minutes)) |

Locally these live in `backend/.env` (git-ignored, copied from `.env.example`). In production they live in `/opt/tzamot/.env` on the VPS. Full per-environment table on the [Environments](environments.md#configuration-per-environment) page.

## Running

All commands from `backend/`, via `uv run` so the project's virtual environment is used automatically:

| Context | Command |
|---|---|
| Local dev | `uv run uvicorn app.main:app --reload --port 8000` (DB in Docker) |
| Container | `uvicorn app.main:app --host 0.0.0.0 --port 8000` via the image's `CMD` |
| Migrations | `uv run alembic upgrade head` |
| Seed (CI / local) | `uv run python -m scripts.seed_test_db` |
| Tests | `uv run pytest` |

## Dockerfile

??? example "backend/Dockerfile (reference)"
    ```dockerfile
    FROM ghcr.io/astral-sh/uv:0.13.6 AS uv
    FROM python:3.13-slim

    ENV PYTHONDONTWRITEBYTECODE=1 \
        PYTHONUNBUFFERED=1 \
        UV_COMPILE_BYTECODE=1 \
        PATH="/app/.venv/bin:$PATH"

    COPY --from=uv /uv /uvx /bin/

    WORKDIR /app

    COPY pyproject.toml uv.lock ./
    RUN uv sync --frozen --no-dev --no-install-project

    RUN groupadd --system app \
        && useradd --system --gid app --home-dir /app --no-create-home app

    COPY --chown=app:app . .

    USER app
    EXPOSE 8000
    CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
    ```

    `--frozen` fails the build if `uv.lock` is out of date — the lockfile is
    the contract. `.dockerignore` keeps local environments, tests, caches, and
    dotenv files out of the build context. The process runs as the unprivileged
    `app` user.
