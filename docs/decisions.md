# Decision Log

Architecture Decision Records (ADRs). Each one captures **what** we decided, **why**, and **what we gave up**, so future developers don't re-litigate settled questions — and know when a decision *should* be revisited.

Format: one short section per decision. Add new ones at the bottom; never edit a decided ADR — supersede it.

---

## ADR-001 · Monorepo

**Date:** 2026-10-23 · **Status:** ✅ Decided

**Context.** Two developers, one product with a backend and a thin static frontend that change together.

**Decision.** One repository, `hthr240/tzamot`, with `backend/`, `frontend/`, `infra/`, `docs/`. See [Project structure](development/project-structure.md).

**Why.** A feature that touches API + UI is one PR, one review. One Kanban board. One clone for onboarding. CI uses path filters so frontend-only changes don't run Python tests.

**Trade-off.** Cloudflare Pages must be pointed at the `frontend/` subdirectory; workflows need `paths:` filters.

**Revisit when:** a third team or a native mobile app appears.

---

## ADR-002 · Python 3.13

**Date:** 2026-10-23 · **Status:** ✅ Decided

**Decision.** Python **3.13** everywhere — developer laptops, CI (`setup-python`), and the Docker base image (`python:3.13-slim`).

**Why.** Already installed on the team lead's machine; FastAPI, SQLAlchemy, Alembic, psycopg all support it. One version avoids "works on 3.12 but not 3.13" surprises.

**Trade-off.** None significant.

---

## ADR-003 · No staging environment for the MVP

**Date:** 2026-10-23 · **Status:** ✅ Decided

**Context.** Staging costs either a second VPS or a second compose stack plus DNS, secrets, and data to maintain — for a 2-person team pre-launch.

**Decision.** Three environments only: **local → CI → production**. A **manual approval gate** before production ([ADR-006](#adr-006-manual-approval-before-production)) is the safety net instead. See [Environments](architecture/environments.md).

**Why.** Faster to launch; less to operate. Cloudflare Pages previews still give visual review of frontend PRs.

**Trade-off.** No full end-to-end rehearsal with production-like data before going live. Mitigated by seeded integration tests in CI and the approval click.

**Revisit when:** real clients depend on the app daily and a bad deploy would cost bookings — then add staging per the plan in [Environments → Adding staging later](architecture/environments.md#adding-staging-later).

---

## ADR-004 · `uv` + `pyproject.toml` for dependencies

**Date:** 2026-10-23 · **Status:** ✅ Decided

**Decision.** Dependencies declared in `backend/pyproject.toml`, locked in `backend/uv.lock`, installed with **`uv sync`**. Ruff, Black, and pytest configuration live in the same `pyproject.toml`.

**Why.** One file instead of `requirements.txt` + `requirements-dev.txt` + `setup.cfg`. The lockfile guarantees laptops, CI, and the Docker image install *identical* versions. `uv` is 10–100× faster than pip, which shortens every CI run and Docker build.

**Trade-off.** One more tool to install (`pip install uv` or the standalone installer). Supersedes the `requirements.txt` approach in the original DevOps report.

---

## ADR-005 · Deploy via GitHub Actions → GHCR → SSH

**Date:** 2026-10-23 · **Status:** ✅ Decided

**Context.** Options were (a) GitHub Actions builds and pushes an image then SSHes into the VPS to restart; (b) Watchtower on the VPS polling for new images; (c) manual SSH.

**Decision.** **(a)**. `deploy.yml` builds `ghcr.io/hthr240/tzamot-api:<sha>`, then over SSH runs `pull → alembic upgrade head → up -d → health check`. See [CI/CD](architecture/cicd.md).

**Why.** Every deploy is visible and logged in the Actions tab; migrations run in a controlled order *before* the new code starts; rollback is re-running a previous workflow. Watchtower deploys silently and cannot sequence migrations.

**Trade-off.** Requires an SSH key in GitHub secrets and a small amount of workflow YAML.

---

## ADR-006 · Manual approval before production

**Date:** 2026-10-23 · **Status:** ✅ Decided

**Decision.** The `deploy` job targets a GitHub **Environment** named `production` with a **required reviewer**. Merging to `main` builds the image automatically; nothing reaches the VPS until a human clicks **Approve**.

**Why.** With no staging ([ADR-003](#adr-003-no-staging-environment-for-the-mvp)), this is the one moment to say "not now" — e.g. avoid deploying while the owner is mid-workday. Free, built into GitHub, and when staging is added later it slots in before this gate without redesign.

**Trade-off.** One extra click per deploy. Alternatives considered: deploy on every merge (fast but risky), deploy on git tag (explicit versions but more ceremony than a 2-person team needs).

---

## ADR-007 · Hetzner VPS + Docker Compose + Caddy; Cloudflare Pages for the frontend

**Date:** 2026-10 (original infra report) · **Status:** ✅ Decided

**Decision.** Backend as three containers (`caddy`, `api`, `db`) on a Hetzner CX22; static frontend on Cloudflare Pages; DNS on Cloudflare.

**Why.** Always-on (no cold starts), no free-tier row/API limits, fixed ≈ €4.50/month, automatic HTTPS, root access. See [Architecture overview → Why these choices](architecture/index.md#why-these-choices).

---

## ADR-009 · Solo main protection and user-controlled PR merges

**Date:** 2026-10-30 · **Status:** Decided and enforced

**Context.** The repository is public and the team lead is currently the only
developer with repository access. We want PR-based development without requiring
an impossible self-approval or a backend check that has not been implemented.

**Decision.** Protect `main` with PRs required, including for administrators;
zero required peer approvals while solo; no force-pushes or branch deletion.
As of 2026-11-08 (#31), merging also requires the `backend` status check from
`.github/workflows/ci.yml` to pass. The user
inspects and merges PRs. The assistant must explain each work phase and
obtain approval before acting, and must not merge without an explicit request.

**Why.** This prevents direct changes to `main` through normal pushes while
allowing a solo owner to merge reviewed work. Requiring the path-filtered Docs
workflow on every PR could leave unrelated PRs waiting indefinitely.

**Trade-off.** Owner and assistant currently use the same GitHub account, so
GitHub cannot enforce different permissions between them or allow the owner
to formally approve their own PR. The user-controlled merge boundary is a
working agreement. Anyone with administrative access can change protection
settings; administrator enforcement applies to the branch update rules.

**Revisit when:** the second developer joins, require one peer approval.
The `backend` check is already required and reports on every pull request,
including docs-only changes. See
[Git workflow](development/workflow.md#branch-protection-on-main).

---

## ADR-010 · Standard-library logging

**Date:** 2026-10-31 · **Status:** ✅ Decided

**Context.** The API needs request ids, structured fields, environment-specific
levels, and full exception tracebacks on stdout/stderr. Uvicorn, SQLAlchemy, and
Alembic already emit records through Python's standard logging system. The team
must choose one application logging API before request and exception middleware
are implemented.

**Options.**

1. Python's standard-library `logging`: built in, widely documented, and
   directly compatible with framework and dependency logs, but requires more
   explicit configuration.
2. `loguru`: a concise API with convenient binding and exception helpers, but
   adds a dependency and requires interception or adapters to combine standard
   library records into one pipeline.

**Decision.** Use the standard-library `logging` package. Configure it once
with `logging.config.dictConfig`; application modules use
`logging.getLogger(__name__)`. Tickets #14 and #15 will add request context,
formatting, middleware, and exception handling.

**Consequences.** Application, Uvicorn, SQLAlchemy, and Alembic logs can share
one configuration without a bridge or additional runtime package. Junior
developers can use Python's standard documentation and familiar APIs. The
project must maintain a small amount of explicit formatter, filter, and handler
configuration, and logging calls are less concise than Loguru's.

**Revisit when:** the implementation in #14 and #15 demonstrates a concrete
requirement that standard logging cannot meet cleanly. Supersede this ADR
rather than editing it.

---

## ADR-008 · Materialised weekly working hours

**Date:** 2026-11-07 · **Status:** ✅ Decided

**Context.** The owner keeps a default week, confirms next week's hours, and
changes a single day when something comes up during the week. Those are
separate edits: confirming Tuesday must not rewrite the default week, and
changing the default week must not wipe a day she already confirmed. Slot
calculation reads concrete windows for one date. The SQLAlchemy models in #19
need this shape before they are written.

**Options.**

1. **Materialise.** Store the default week in `weekly_hours`. Copy it into
   dated `availability` rows. Confirmation and mid-week edits change those
   dated rows. Queries read the dated rows.
2. **Compute.** Store the default week plus exceptions, and merge them on every
   slot or schedule read. A week is not stored as its own data.

**Decision.** Materialise. See [Data model → Availability](architecture/data-model.md#availability).

Three tables:

- `weekly_hours` is the default week: `weekday` (`0` Sunday through `6`
  Saturday), `start_time`, `end_time`. Several rows on one weekday are a split
  shift. A weekday with no rows is closed in the template.
- `availability_days` is one row per generated date, with a `confirmed` flag.
- `availability` holds the windows for a date. The slot algorithm reads this
  table only. Several rows are a split shift. A confirmed date with no windows
  is a closed day.

A generator copies the template onto upcoming dates. Sprint 2 chooses how many
weeks ahead to keep; the tables do not depend on that number. The next week is
always present so she can verify it. Verifying a week sets `confirmed` on
those dates and leaves their windows as they are. Changing one day replaces
that date's windows and sets `confirmed`. Editing the template rebuilds windows
only where `confirmed` is false.

**Consequences.** A closed day needs its `availability_days` row. Missing
windows would otherwise mean both "she closed it" and "it has not been
generated yet." Sprint 2 implements generation, weekly confirmation, and
single-day edits on top of these tables. #19 only models them.

**Revisit when:** she needs more than one default week, such as a separate
holiday pattern. Supersede this ADR rather than editing it.

---

## ADR-011 · Static `ADMIN_TOKEN` bearer auth

**Date:** 2026-11-21 · **Status:** ✅ Decided

**Context.** Routes under `/admin/*` must not rely on an unlisted `admin.html`
URL alone. The MVP needs something a solo admin can use from her phone without
building accounts, OAuth, or email magic links.

**Decision.** Protect every `/admin/*` route with
`Authorization: Bearer <ADMIN_TOKEN>`. The token comes from the `ADMIN_TOKEN`
environment variable (local `dev-token`, CI `ci-token`, production secret on
the VPS). FastAPI applies a shared dependency on the admin router. See
[Backend → API surface](architecture/backend.md#api-surface-mvp) and
[Environments](architecture/environments.md#configuration-per-environment).

**Why.** One shared secret matches the single-owner product, reuses config we
already ship, and is enough until a second admin or stronger threat model
appears. Constant-time comparison avoids leaking the token length via timing.

**Trade-off.** Anyone who learns the token has full admin API access. The
frontend must not commit the token; the admin enters or stores it locally
(session/local storage) when calling `/admin/*`.

**Revisit when:** more than one admin needs separate credentials, or the
threat model requires rotation/expiry beyond editing the VPS `.env`.

---

## ADR-012 · Slot step of 30 minutes

**Date:** 2026-11-28 · **Status:** ♻️ Superseded by [ADR-013](#adr-013-slot-step-of-15-minutes)

**Context.** The booking algorithm generates candidate start times inside each
availability window. Sprint 3 initially chose 30 minutes.

**Decision (historical).** Use **30 minutes** via `SLOT_STEP_MINUTES`.

**Superseded because:** the owner asked for a finer grid during Sprint 3
closeout (#107).

---

## ADR-013 · Slot step of 15 minutes

**Date:** 2026-11-28 · **Status:** ✅ Decided

**Context.** ADR-012 locked 30-minute starts. After trying the client flow, the
owner wants denser options so services can start on quarter hours.

**Options.**

1. Keep **30 minutes** (ADR-012) — fewer taps, coarser packing.
2. **15 minutes** — more choice; lists are longer on long open windows.

**Decision.** Use **15 minutes**. `SLOT_STEP_MINUTES` defaults to `15` on
`Settings`. See [Booking algorithm](architecture/booking-algorithm.md) and
[Environments](architecture/environments.md#configuration-per-environment).

**Consequences.** Candidate starts are `window.start`, `window.start + 15m`, …
while `start + duration` still fits. Worked examples in the business rules may
still illustrate a 30-minute step for readability; production/default is 15.

**Revisit when:** the owner finds the list too long, or wants 5-/10-minute steps.

---

## Pending decisions

| Topic | Options | Owner | Target |
|---|---|---|---|
| Domain name | `*.co.il` registrar | Team lead | Before Sprint 4 |
| ~~Slot granularity~~ | **15** / 30 min | | **15** — [ADR-013](#adr-013-slot-step-of-15-minutes) |
| Client cancellation lookup | Token link vs phone lookup | Both | Sprint 4 |
