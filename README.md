# Tzamot — צמות

Mobile-first Hebrew PWA for booking braids and hair-styling appointments.
Clients book with a name and phone number; the owner manages services, hours,
and the calendar from her phone.

**Stack today:** FastAPI · SQLAlchemy · Alembic · PostgreSQL · vanilla JS · Docker  
**Planned for launch:** Caddy · Cloudflare Pages · Hetzner (Sprint 4)

## Quick start

**Prerequisites:** Docker Desktop, Python 3.13, [uv](https://docs.astral.sh/uv/)

```powershell
# First time
git clone https://github.com/hthr240/tzamot.git
cd tzamot
cd backend && uv sync && copy .env.example .env && cd ..

# Every day — starts Postgres, migrates, API (:8000), frontend (:5500)
.\dev-up.cmd
# Optional: .\dev-up.cmd --seed
```

| URL | What |
|---|---|
| http://127.0.0.1:8000/docs | API (Swagger) |
| http://127.0.0.1:5500 | Frontend |
| `127.0.0.1:5432` | Postgres (`tzamot` / `tzamot` / `tzamot`) |

Stop the API and frontend with Ctrl+C. The database keeps running; stop it with
`docker compose down` (data stays in the volume).

macOS / Linux: `./dev-up.sh` (same flags). Optional wrapper: `just up` / `just down`
if [Just](https://github.com/casey/just) is installed.

Full walkthrough: [Local setup](docs/development/local-setup.md).

## Repository layout

| Path | Role |
|---|---|
| `backend/` | FastAPI app, migrations, tests, Dockerfile |
| `frontend/` | Static client + admin UI (no build step) |
| `infra/` | Local Postgres Compose (`docker-compose.dev.yml`) |
| `docs/` | MkDocs source |
| `compose.yaml` | Root entry → imports `infra/` (run Compose from here) |
| `dev-up.*` | One-command local stack launcher |

## Documentation

Full docs live in [`docs/`](docs/) and publish as an MkDocs Material site.

- **New here?** → [Onboarding](docs/onboarding.md)
- Product → [docs/product/](docs/product/index.md)
- Architecture → [docs/architecture/](docs/architecture/index.md)
- Dev workflow / CI → [docs/development/](docs/development/index.md)
- Roadmap → [docs/roadmap/index.md](docs/roadmap/index.md)

### Run the docs locally

On Windows, double-click [`open-docs.cmd`](open-docs.cmd) (Chrome window; server
stops when the window closes). Or from VS Code: **Tasks: Run Task** →
**Open documentation in Chrome**.

```bash
pip install mkdocs-material
mkdocs serve        # http://127.0.0.1:8000 — stop the API first if it is using that port
```

## Status

| Sprint | Status |
|---|---|
| 1 — Foundation & Local Dev | Done |
| 2 — Admin Core | Done |
| 3 — Booking Engine | Closeout in progress |
| 4 — PWA & Launch | Not started |

Details: [roadmap](docs/roadmap/index.md).
