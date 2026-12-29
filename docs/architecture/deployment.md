# Deployment & Hosting

How the system runs in production. Frontend on **Cloudflare Pages**, backend on a **Hetzner Cloud VPS** running three Docker containers behind **Caddy**.

!!! info "Related pages"
    - **How code gets here:** [CI/CD pipeline](cicd.md) — GitHub Actions builds the image and deploys over SSH after approval.
    - **What differs per environment:** [Environments](environments.md).
    - **Why these choices:** [Decision log](../decisions.md).

!!! warning "Launch is on hold"
    Nothing is bought and no server exists yet. The files in `infra/` are ready
    to copy onto a VPS after spend approval. Hostnames below are the documented
    design (`tzamot.co.il` / `api.tzamot.co.il`); the domain is not purchased.

## Frontend — Cloudflare Pages

| Setting | Value |
|---|---|
| Source | GitHub repo `hthr240/tzamot`, frontend directory |
| Build command | *none* (static files) |
| Production branch | `main` → `https://tzamot.co.il` |
| Preview deployments | Every PR gets `https://<hash>.tzamot.pages.dev` |
| Custom domain | Root domain via Cloudflare DNS (CNAME flattening) |

Pushes to `main` deploy within seconds. No action needed from developers.

## Backend — Hetzner Cloud VPS

| Setting | Value |
|---|---|
| Instance | **CX23** — 2 vCPU, 4 GB RAM, 40 GB disk |
| Location | Germany (Hetzner data centre) |
| OS | Ubuntu LTS |
| Installed | Docker Engine + Compose plugin, `ufw` (allow 22, 80, 443) |
| Access | SSH key only; password login disabled |

Hetzner retired the CX22 plan. CX23 is the current equivalent (same vCPU and RAM).

### Containers

```mermaid
flowchart LR
    subgraph VPS["docker-compose.prod.yml"]
        caddy["<b>caddy</b><br/>image: caddy<br/>ports 80, 443<br/>volumes: Caddyfile, caddy_data"]
        api["<b>api</b><br/>image: ghcr.io/hthr240/tzamot-api<br/>env: DATABASE_URL, …<br/>no published ports"]
        db["<b>db</b><br/>image: postgres:16<br/>volume: pg_data<br/>no published ports"]
    end
    caddy --> api --> db
```

| Container | Image | Published ports | Persistent volume | Purpose |
|---|---|---|---|---|
| `caddy` | `caddy:2` | 80, 443 | `caddy_data` (certificates), `caddy_config` | TLS termination, reverse proxy to `api:8000` |
| `api` | `ghcr.io/hthr240/tzamot-api:<sha>` built from `backend/Dockerfile` | — | — | FastAPI via uvicorn |
| `db` | `postgres:16` | — | `pg_data` | Data survives container restarts and image upgrades |

Every service uses `restart: unless-stopped` and Docker `json-file` log rotation (`max-size: 10m`, `max-file: 5`).

### Compose and Caddyfile

The checked-in files are the source of truth:

- [`infra/docker-compose.prod.yml`](https://github.com/hthr240/tzamot/blob/main/infra/docker-compose.prod.yml) — Caddy, API, Postgres
- [`infra/Caddyfile`](https://github.com/hthr240/tzamot/blob/main/infra/Caddyfile) — reverse proxy
- [`infra/.env.production.example`](https://github.com/hthr240/tzamot/blob/main/infra/.env.production.example) — every required variable, placeholders only

`api` has no published ports. Caddy is the only public listener. `db` is reachable only on the Compose network.

The API image is `${API_IMAGE:-ghcr.io/hthr240/tzamot-api:latest}`. Production deploys set `API_IMAGE` to the immutable tag `ghcr.io/hthr240/tzamot-api:<git-sha>` (see [CI/CD → Stage 2](cicd.md#stage-2-build-publish-the-image-on-merge-to-main)). `:latest` is a convenience alias when `API_IMAGE` is unset.

### Hostname (`API_DOMAIN`)

The Caddyfile site address is `{$API_DOMAIN:api.tzamot.co.il}`. Compose passes `API_DOMAIN` into the Caddy container.

`tzamot.co.il` is the documented and expected domain (also hard-coded in `frontend/js/config.js`), but it is not purchased yet. Keeping the hostname in `.env` means launch can change it without editing the Caddyfile. Default and documented value: **`api.tzamot.co.il`**.

Caddy obtains a Let's Encrypt certificate on first start for a public hostname and renews it automatically.

### Environment variables

Copy [`infra/.env.production.example`](https://github.com/hthr240/tzamot/blob/main/infra/.env.production.example) to `/opt/tzamot/.env` and replace placeholders. Never commit `.env`. Compose reads this file both for interpolation (`API_IMAGE`, `API_DOMAIN`) and as `env_file` for `api` and `db`.

| Variable | Used by | Production value |
|---|---|---|
| `API_IMAGE` | Compose | `ghcr.io/hthr240/tzamot-api:<git-sha>` |
| `API_DOMAIN` | Caddy | `api.tzamot.co.il` (until the purchased hostname is known) |
| `POSTGRES_USER` | `db` | `tzamot` |
| `POSTGRES_PASSWORD` | `db` | secret — must match the password in `DATABASE_URL` |
| `POSTGRES_DB` | `db` | `tzamot` |
| `ENV` | API | `production` |
| `DATABASE_URL` | API | `postgresql+psycopg://tzamot:<secret>@db:5432/tzamot` |
| `LOG_LEVEL` | API | `INFO` |
| `CORS_ORIGINS` | API | `https://tzamot.co.il` |
| `TZ` | API | `Asia/Jerusalem` |
| `ADMIN_TOKEN` | API | secret |
| `SLOT_STEP_MINUTES` | API | `15` |

### Startup order

`api` depends on `db` being healthy. Migrations are run **by the deploy workflow** as an explicit step (`docker compose run --rm api alembic upgrade head`) before `up -d` — see [CI/CD → Stage 4](cicd.md#stage-4-deploy-to-the-vps). The API never starts against an un-migrated schema. Alembic config (`alembic.ini` and `alembic/`) is copied into the image with the rest of `backend/`.

### Files on the VPS

```
/opt/tzamot/
├── docker-compose.prod.yml     copied from infra/
├── Caddyfile                   copied from infra/
└── .env                        created by hand from infra/.env.production.example — never in git
```

### Local smoke test (no VPS)

From the repository root, with Docker running:

```bash
cp infra/.env.production.example infra/.env
# Point Compose at a locally built image and a local hostname:
#   API_IMAGE=ghcr.io/hthr240/tzamot-api:local
#   API_DOMAIN=localhost          # Caddy internal TLS; curl -k
#   # or API_DOMAIN=:80           # plain HTTP on port 80
docker build -t ghcr.io/hthr240/tzamot-api:local backend
docker compose -f infra/docker-compose.prod.yml up -d db
docker compose -f infra/docker-compose.prod.yml run --rm api alembic upgrade head
docker compose -f infra/docker-compose.prod.yml up -d
curl -kfsS https://localhost/health
```

`infra/.env` is git-ignored. Use placeholder secrets only on a laptop.

## DNS

Managed in **Cloudflare**.

| Record | Type | Target | Proxy |
|---|---|---|---|
| `tzamot.co.il` | CNAME | `tzamot.pages.dev` | ☁️ proxied |
| `api.tzamot.co.il` | A | `<VPS public IP>` | ☁️ proxied (or DNS-only if Caddy's HTTP challenge is preferred) |

!!! tip "Cloudflare proxy + Caddy"
    If the `api` record is proxied, Cloudflare terminates TLS at its edge and connects to the VPS. Set Cloudflare SSL mode to **Full (strict)** so the hop to Caddy is also encrypted. Alternatively keep `api` DNS-only and let Caddy handle everything — simpler for the MVP.

## Launch checklist (Sprint 4)

- [ ] Register the domain
- [ ] Add domain to Cloudflare, switch nameservers
- [ ] Connect repo to Cloudflare Pages: root directory `frontend/`, production branch `main`
- [ ] Provision Hetzner CX23, add SSH key, disable password login, `ufw allow 22,80,443`, install Docker
- [ ] Create a dedicated deploy SSH key; add to VPS and to the GitHub `production` environment — see [CI/CD → First enablement checklist](cicd.md#first-enablement-checklist)
- [ ] `mkdir /opt/tzamot`; copy `docker-compose.prod.yml` + `Caddyfile`; write `.env` by hand from `.env.production.example`
- [ ] First `docker compose up -d` by hand so Caddy obtains certificates → verify `https://api.tzamot.co.il/health`
- [ ] Point DNS records, verify SSL on both hostnames
- [ ] Set `CORS_ORIGINS` to the production frontend URL
- [ ] Trigger `deploy.yml` from Actions and approve — confirm the automated path works
- [ ] Smoke-test a full booking from a phone

## Operations

| Topic | Plan |
|---|---|
| **Secrets** | `/opt/tzamot/.env` on the VPS; `DEPLOY_*` SSH secrets in the GitHub `production` Environment; nothing in images — see [Environments → Where secrets live](environments.md#where-secrets-live) |
| **Logs** | Docker `json-file` driver with rotation (`max-size: 10m`, `max-file: 5`); `docker compose logs -f api` — see [Logging](../development/logging.md) |
| **Backups** | Nightly `pg_dump` via a cron job or sidecar container to Hetzner Storage Box or Cloudflare R2 (free 10 GB). **Set up before real clients book** — Sprint 4 checklist. |
| **Monitoring** | Free uptime check on `https://api.tzamot.co.il/health` (e.g. UptimeRobot) alerting the team lead's phone |
| **Updates** | `apt upgrade` + `docker compose pull db caddy` monthly; Postgres major upgrades are a deliberate, backed-up task |
| **Rollback** | Re-run the previous green `Deploy` workflow — see [CI/CD → Rollback](cicd.md#rollback) |
