# CI/CD Pipeline Design

How code moves from a developer's laptop to production, and what checks it passes on the way.

!!! warning "Launch is on hold"
    The backend CI workflow runs on pull requests targeting `main`.
    `.github/workflows/deploy.yml` is in the repository: pull requests build
    the API image, and a push to `main` publishes it to GHCR. The SSH deploy
    job stays **skipped** until the owner creates the `production` Environment,
    adds the secrets below, and sets the repository variable
    `DEPLOY_ENABLED` to `true`. No VPS or domain exists yet.

- **CI** (Continuous Integration) — *automatic checking*: every pull request is linted and tested on a throwaway GitHub server. Defined in [`ci.yml`](../development/ci-pipeline.md).
- **CD** (Continuous Deployment) — *image publish, then a gated install*: a merge to `main` builds and pushes the Docker image. Production install happens only after a manual **Deploy** run, the `DEPLOY_ENABLED` variable, and a human **Approve** click. Defined in `deploy.yml` (this page).

## End-to-end flow

```mermaid
flowchart TB
    subgraph Dev["Developer"]
        A[Push branch / open PR]
    end

    subgraph CI["ci.yml — on every PR"]
        B[Ruff + Black]
        C[Postgres service container<br/>alembic upgrade head<br/>seed · pytest]
        D[docker build backend/<br/>sanity check, not pushed]
        B --> C --> D
    end

    subgraph CDPR["deploy.yml — on every PR"]
        B2[build job<br/>docker build backend/<br/>not pushed]
    end

    E{Review ✓<br/>CI ✓}
    F[Merge to main]

    subgraph CD["deploy.yml — on push to main"]
        G["build-and-push job<br/>docker build → push<br/>ghcr.io/hthr240/tzamot-api:&lt;sha&gt; + :latest"]
        S["deploy job skipped<br/>unless workflow_dispatch<br/>and vars.DEPLOY_ENABLED == true"]
        G --> S
    end

    subgraph Manual["deploy.yml — manual run from main"]
        H{{"⏸ Environment: production<br/>waits for a required reviewer<br/>to click Approve"}}
        I["deploy job<br/>SSH to VPS →<br/>copy Compose + Caddyfile<br/>docker compose pull<br/>alembic upgrade head<br/>docker compose up -d<br/>retry /health"]
        H --> I
    end

    subgraph Pages["Cloudflare Pages"]
        P1[PR → preview URL]
        P2[main → tzamot.co.il]
    end

    A --> CI --> E -- yes --> F --> CD
    A --> CDPR
    A --> P1
    F --> P2
    F -.-> Manual
```

## Stage 1 — CI on every pull request

Unchanged from the [CI pipeline](../development/ci-pipeline.md) page, with two additions now that the layout is decided:

| Addition | Why |
|---|---|
| **Required-check reporting** | Backend/infra changes must be covered. If expensive work is conditional, still report the required result on every PR; a workflow skipped by path filters cannot safely be required. |
| **`docker build` step** | Catches a broken `Dockerfile` *before* merge, so `deploy.yml` never fails on build. The image is built but **not pushed**. |

`deploy.yml` also builds `backend/Dockerfile` on every pull request (`build` job, no push, GitHub Actions cache). That is the CD workflow proving the same Dockerfile, not a second required check. The required check remains `CI / backend`.

Dependencies are installed with **`uv sync --frozen`** from `uv.lock`, so CI uses exactly the versions developers have locally.

## Stage 2 — Build & publish the image (on merge to `main`)

```
ghcr.io/hthr240/tzamot-api:<git-sha>     ← immutable, what gets deployed
ghcr.io/hthr240/tzamot-api:latest        ← convenience alias
```

- **GHCR** (GitHub Container Registry) is free for this repo and uses the automatic `GITHUB_TOKEN` — no extra account.
- Only the `build-and-push` job has `packages: write`. Pull-request builds have `contents: read` and never log in to GHCR.
- Tagging by **full commit SHA** means every deploy is traceable to an exact commit and rollback is "deploy the previous SHA".
- The image gets OCI labels, including `org.opencontainers.image.source` pointing at this repository (`docker/metadata-action` adds that label).
- The image contains code + dependencies only. **No `.env`, no secrets.**
- After the first successful publish, set the GHCR package visibility to **public** so the VPS can `docker compose pull` without a registry password. Until that package exists, there is nothing to configure.

A manual **Deploy** run from `main` with an empty `image_tag` rebuilds and pushes the current commit, then continues to the deploy gate. A manual run that passes a previous SHA skips the rebuild and deploys that existing image.

## Stage 3 — Deploy gate (disabled until launch)

The `deploy` job is skipped unless **all** of these are true:

1. The workflow was started with **workflow_dispatch** (Actions → Deploy → Run workflow).
2. The selected ref is `main`.
3. The repository variable `DEPLOY_ENABLED` is exactly `true`.
4. The `build-and-push` job succeeded, or was skipped because this run is a rollback to an existing SHA.

A push to `main` with `DEPLOY_ENABLED` unset (the default) publishes the image and **skips** `deploy`. A skipped job does not open an Environment, does not read Environment secrets, and does not fail the workflow. That is what keeps every merge green while launch is on hold and the `production` Environment does not exist yet.

GitHub **Environments** (Settings → Environments → `production`) — the owner creates this later; it is not created by this repository:

| Setting | Value |
|---|---|
| Required reviewers | Repository owner |
| Deployment branches | `main` only |
| Environment secrets | `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS` |

When the `deploy` job reaches this environment, the run **pauses** and GitHub shows a *"Review deployments"* button. Nothing touches production until someone clicks it. This is the safety net that replaces staging for the MVP — deploy during quiet hours, never mid-afternoon on a Friday.

Repository variable (Settings → Secrets and variables → Actions → Variables):

| Variable | Default | Purpose |
|---|---|---|
| `DEPLOY_ENABLED` | unset | Set to `true` only after the VPS, DNS, Environment, and secrets exist. Any other value, including unset, skips `deploy`. |

## Stage 4 — Deploy to the VPS

The `deploy` job checks out the repo, pins the VPS host key from `DEPLOY_KNOWN_HOSTS` (`StrictHostKeyChecking=yes`; host-key checking is never turned off), copies `infra/docker-compose.prod.yml` and `infra/Caddyfile` to `/opt/tzamot/`, then over SSH runs:

```bash
cd /opt/tzamot
# API_IMAGE is written into .env as ghcr.io/hthr240/tzamot-api:<sha>
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml run --rm api alembic upgrade head
docker compose -f docker-compose.prod.yml up -d
# Caddy reload, then retry https://<API_DOMAIN>/health
# (falls back to the same URL resolved to 127.0.0.1 on the VPS)
```

`API_DOMAIN` is read from `/opt/tzamot/.env` (documented default `api.tzamot.co.il`). The health check requires HTTP success and a JSON body with `"status":"ok"` and `"database":"ok"`. It retries for about two minutes, then fails the job.

Order matters: **migrate first, then restart** — the new code never runs against an old schema. If `alembic` or the health check fails, the job goes red. `up -d` runs only after migrations succeed.

The workflow never prints secret values. The SSH private key is written to a file on the runner and deleted at the end of the job.

??? example ".github/workflows/deploy.yml"
    The checked-in workflow is the source of truth. Summary of jobs:

    | Job | When it runs | Permissions | What it does |
    |---|---|---|---|
    | `build` | Pull request targeting `main` | `contents: read` | Build `backend/Dockerfile`, no push, GHA cache |
    | `build-and-push` | Push to `main`, or manual run from `main` that is not a rollback | `contents: read`, `packages: write` | Build and push `:<sha>` and `:latest` |
    | `deploy` | Manual run from `main` **and** `vars.DEPLOY_ENABLED == 'true'` | `contents: read`; Environment `production` | SSH deploy, migrate, health check |

    Triggers: `pull_request` and `push` to `main`, plus `workflow_dispatch` with optional `image_tag` (full git SHA) for rollback.

## Rollback

1. Open **Actions → Deploy → Run workflow**, select `main`, and set `image_tag` to the full SHA of the last green deploy. Leave `image_tag` empty to rebuild and deploy the current `main` commit.
2. Approve the `production` Environment when GitHub asks.
3. Alembic **downgrades are not run automatically** — if a migration must be reverted, do it deliberately by hand.

On the VPS you can also pin the previous image yourself: `API_IMAGE=ghcr.io/hthr240/tzamot-api:<previous-sha> docker compose -f docker-compose.prod.yml up -d`. Prefer the workflow so migrations and the health check still run.

## Frontend deployment

Handled entirely by **Cloudflare Pages** — no workflow needed:

| Event | Result |
|---|---|
| Open / update a PR | Preview URL `https://<hash>.tzamot.pages.dev` posted on the PR |
| Merge to `main` | `https://tzamot.co.il` updated within seconds |

Pages settings: root directory `frontend/`, no build command, production branch `main`.

## Docs deployment

[`docs.yml`](https://github.com/hthr240/tzamot/blob/main/.github/workflows/docs.yml): strict `mkdocs build` on every docs PR; publish to GitHub Pages on `main`.

## First enablement checklist

Do these only after spend approval, a VPS, and DNS exist. This repository does **not** create the Environment, secrets, or variables.

- [ ] Settings → Environments → **New environment** named `production`
- [ ] Required reviewers: the repository owner
- [ ] Deployment branches: `main` only
- [ ] Generate a dedicated deploy SSH key pair. Public key → VPS `~/.ssh/authorized_keys`. Private key → Environment secret `DEPLOY_SSH_KEY` (the full PEM, including begin/end lines)
- [ ] Environment secret `DEPLOY_HOST` — VPS hostname or public IP, matching the name in `known_hosts`
- [ ] Environment secret `DEPLOY_USER` — SSH user that can run Docker in `/opt/tzamot`
- [ ] Environment secret `DEPLOY_KNOWN_HOSTS` — output of `ssh-keyscan -H "$DEPLOY_HOST"` (or the unhashed host-key lines). The workflow pins this key with `StrictHostKeyChecking=yes`
- [ ] On the VPS: `mkdir /opt/tzamot`, create `.env` by hand from `infra/.env.production.example`
- [ ] First `docker compose up -d` by hand so Caddy obtains certificates; confirm `https://<API_DOMAIN>/health`
- [ ] After the first `build-and-push` on `main`, set the GHCR package `tzamot-api` visibility to public (or configure a pull credential on the VPS)
- [ ] Settings → Secrets and variables → Actions → Variables → `DEPLOY_ENABLED` = `true`
- [ ] Actions → Deploy → Run workflow on `main`, leave `image_tag` empty, approve the Environment
- [ ] Confirm the run is green and `https://<API_DOMAIN>/health` returns `"status":"ok"`
- [ ] To roll back: Run workflow again with `image_tag` set to the previous green SHA
- [x] Mark `backend` (CI) as a required status check on `main` — #31
- [ ] Connect repo to Cloudflare Pages
