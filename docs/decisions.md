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

## ADR-014 · Hybrid client cancellation lookup

**Date:** 2026-12-25 · **Status:** ✅ Decided

**Context.** Clients cancel without an account ([Client features](product/client-features.md#self-service-cancellation)).
The MVP still has no SMS, email, or WhatsApp send ([Out of scope](product/out-of-scope.md)).
Sprint 4 must pick how a client finds the appointment before `#136` (`DELETE /appointments/{id}`)
and `#137` (cancel UI) can start. Bookings already store `client_first_name`,
`client_last_name`, and Israeli mobile `client_phone` (`05` + eight digits).
Alembic head on `main` is `c119e5f6a7b8`. Admin cancel stays on
`DELETE /admin/appointments/{id}` and is out of this decision.

**Options.**

1. **Token link only.** `POST /appointments` returns a secret; the confirmation
   screen shows a bookmarkable cancel URL. Strong against guessing. Clients who
   lose the link cannot self-cancel, and the MVP cannot resend it.
2. **Phone lookup only.** A "find my appointment" form. Easy after a lost
   confirmation. Phone numbers are guessable; listing by phone alone leaks
   other people's bookings.
3. **Hybrid.** Token link is the primary path. Phone plus a second factor
   already collected at booking is the fallback when the link is gone.

**Decision.** Hybrid. Team lead choice for `#135`.

**Primary path.** On a successful `POST /appointments`, generate a high-entropy
opaque cancel token, return it once, and show a copyable / bookmarkable link
on the confirmation screen (`cancel.html?token=…`). The raw token is the
capability. Anyone who holds the link can look up that one appointment and
cancel it when the [24-hour rule](product/business-rules.md#24-hour-cancellation-rule)
allows.

**Fallback path.** A client who lost the link opens `cancel.html` and submits
**phone + last name**. Both values were required at booking (`#119` / PR #160).
The API returns only that client's matching upcoming bookings, with no phone
and no other clients' rows. Last name is the lightweight second factor so a
guessed mobile number is not enough to enumerate the calendar.

SMS OTP and WhatsApp verification stay future hardening. The MVP does not send
messages.

### Data model (`#136`)

Add a nullable `cancel_token_hash` column on `appointments` (Alembic revision
after current head `c119e5f6a7b8`):

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `cancel_token_hash` | `varchar(64)` | unique, nullable, indexed | SHA-256 hex digest of the raw token. `NULL` on rows booked before this column exists. |

Implementation defaults for `#136`:

- Generate the raw token with `secrets.token_urlsafe(32)` (URL-safe, ~43
  characters, 256 bits of entropy).
- Persist **only** `hashlib.sha256(raw.encode("utf-8")).hexdigest()`. Compare
  with `hmac.compare_digest`. A unique index makes token lookup a single
  indexed read.
- Return the raw token **once**, on the `201` body of `POST /appointments`, as
  `cancel_token`. Do not store the raw value. Do not log it. Do not put it on
  admin list responses.
- Existing rows keep `cancel_token_hash = NULL`. Those appointments stay
  cancellable through the phone + last name fallback. `#136` does not need to
  backfill tokens for historical rows.
- Storing the SHA-256 hash is the simplest secure default: a database leak
  does not yield working cancel links. Raw-token storage is rejected.

See [Data model → appointments](architecture/data-model.md#appointments).

### API contract (`#136`)

Keep the client cancel verb as **`DELETE /appointments/{id}`**, matching the
`#136` title. Lookup is a separate read so the UI can show a summary and a
confirm step before deleting. Admin cancel is unchanged.

Phone matching reuses the booking rule already in `AppointmentCreate`: strip
whitespace, require exactly `05` followed by eight digits. The current API
does **not** rewrite `+972`, dashes, or spaces into that form; lookup must
not invent a second phone grammar. Last name matching strips whitespace and
compares to stored `client_last_name`.

#### `POST /appointments` (extend the existing `201` body)

Keep the current fields (`id`, `service_id`, `client_first_name`,
`client_last_name`, `client_name`, `client_phone`, `starts_at`, `ends_at`,
`status`) and add `cancel_token` (raw, once). `#137` builds the cancel link
from this value. Later reads never return the raw token.

#### Primary lookup — `GET /appointments/lookup?token=`

`GET` with the raw token in the query string, because the cancel page already
receives `?token=` from the confirmation link.

- **200** — one appointment summary (shape below). Include `status` so the UI
  can say the booking is already cancelled.
- **404** — unknown, malformed, or `NULL`-hash token. Body:
  `{"detail":"Appointment not found","code":"not_found"}`.
- Do **not** return `client_phone`, last name, or any other client's data.

#### Fallback lookup — `POST /appointments/lookup`

JSON body: `{ "client_phone": "05XXXXXXXX", "client_last_name": "…" }`.
`POST` keeps the phone and last name out of query strings and access logs.

- Match `status = booked` rows for that phone **and** last name whose
  `starts_at` is still in the future (`Asia/Jerusalem` clock via
  `business_now()`).
- **200** — `{ "appointments": [ …summaries… ] }`. Empty list is **200** with
  `"appointments": []`, not a distinct "wrong last name" error.
- **422** — phone or last name fails the same validation as booking.
- Response summaries use the same minimal shape as the token lookup.

A phone-only lookup is rejected: the same mobile may appear on many
appointments ([Business rules → Identity](product/business-rules.md#identity)),
and phone-only listing would expose other people's times.

#### Summary shape (both lookups)

```json
{
  "id": 184,
  "service_id": 3,
  "service_name": "…",
  "starts_at": "2026-12-28T10:00:00+02:00",
  "ends_at": "2026-12-28T13:30:00+02:00",
  "status": "booked",
  "cancellable": true
}
```

`cancellable` is `true` only when `status = booked` and
`now <= starts_at - 24 hours` in `Asia/Jerusalem`. The UI may hide the
confirm button from this flag; the API still enforces the rule on `DELETE`.

#### Cancel — `DELETE /appointments/{id}`

Authorize with **exactly one** client proof (admin continues to use
`/admin/appointments/{id}` + bearer token):

1. **Token path.** Header `X-Cancel-Token: <raw cancel token>`. Hash the
   header value and match it to that row's `cancel_token_hash`. Prefer the
   header over a query string so API access logs do not store the secret.
   The bookmarkable **page** URL may still carry `?token=`; that is the
   confirmation link, not the API call.
2. **Phone path.** JSON body
   `{ "client_phone": "05XXXXXXXX", "client_last_name": "…" }` that matches
   the row. `DELETE` with a JSON body is supported by `fetch()` in `#137`.

Results:

| Outcome | Status | Body / log |
|---|---|---|
| Soft-cancel succeeded | **204** | Set `status = cancelled`, `cancelled_at = business_now()`. Log `appointment.cancelled` at INFO with `id`, `service_id`, `starts_at`, masked phone. |
| Already cancelled, proof valid | **204** | Idempotent, same as admin cancel. Do not rewrite `cancelled_at`. |
| Proof missing or does not match this `id` | **404** | Same generic `not_found` body as a failed lookup. |
| `now > starts_at - 24h` | **409** | `{"detail":"Cancellation is only allowed at least 24 hours before the start","code":"cancellation_too_late"}`. Log `cancellation.refused` at WARNING. |
| Unknown `id` | **404** | Generic `not_found`. |

The 24-hour check uses the server clock in **Asia/Jerusalem**
(`now <= starts_at - 24h`), including equality at exactly 24 hours.
`#136` tests: exactly 24 h (allowed), 23 h 59 m (refused), 25 h (allowed),
and at least one DST-adjacent case. Freeze time in tests.

After a successful client cancel, `GET /slots` already ignores
`status = cancelled` rows, so the interval is free for new bookings. The
PostgreSQL exclusion constraint is also `WHERE (status = 'booked')`.

#### Abuse mitigations (MVP)

- Token entropy makes guessing the primary path impractical.
- Phone fallback requires last name and returns a generic empty list / 404,
  never "phone exists but last name is wrong".
- Log failed lookups at WARNING as `cancellation.lookup_failed` with a
  **masked** phone (`05******12`) and no last name.
- Apply a simple in-process rate limit on both lookup routes and on client
  `DELETE /appointments/{id}`: **20 requests / 15 minutes / client IP**.
  Over limit → **429** `{"detail":"Too many requests","code":"rate_limited"}`.
- Do not log raw cancel tokens, full phones, or last names at INFO.

OTP / WhatsApp proof is a later hardening option once the product can send
messages.

### UX contract (`#137`)

Use a dedicated **`cancel.html`** (plus `js/cancel.js`) so the booking
pipeline on `index.html` stays linear. Issue `#137` allows either a new page
or a section of `index.html`; a separate page keeps `?token=` links,
service-worker allow-listing, and Back navigation easier.

Hebrew, RTL, mobile-first, same brand tokens as booking.

1. **Confirmation (`index.html`).** After `POST /appointments`, show the
   existing summary **and** a copyable cancel link
   (`cancel.html?token=<cancel_token>`), with a control to copy it. Short
   Hebrew hint: שמרי את הקישור לביטול התור. אם הקישור אבד, אפשר לבטל עם
   טלפון ושם משפחה.
2. **Home.** A quiet **ביטול תור** link to `cancel.html` (no token) so a
   client who lost the confirmation can reach the fallback form.
3. **Token landing.** On load, read `new URLSearchParams(window.location.search).get("token")`.
   If present, call `GET /appointments/lookup?token=` and skip the form.
4. **Fallback form.** Fields: טלפון נייד (`05XXXXXXXX`) and שם משפחה.
   Submit `POST /appointments/lookup`. If several upcoming bookings match,
   list them (service, local date/time, cancellable) and let the client pick
   one.
5. **Confirm step.** Show the summary. Primary action **ביטול התור** only
   when `cancellable` is true. Then `DELETE /appointments/{id}` with
   `X-Cancel-Token` or the phone + last name body, depending on the path
   used to find the row.
6. **Copy guidance (Hebrew).**
   - Success: **התור בוטל**.
   - 24 h refusal (`cancellation_too_late`): **לא ניתן לבטל פחות מ־24 שעות לפני התור. אנא צרי קשר עם הסלון.**
   - Not found / empty lookup: **לא מצאנו תור מתאים. בדקי את הפרטים או פני לסלון.**
   - Rate limited: **יותר מדי ניסיונות. נסי שוב בעוד כמה דקות.**
7. **Back.** **חזרה** returns to `index.html` home, consistent with `#120`.
   Do not trap the client on `cancel.html`.

Map API `code` values to these strings in the cancel UI (`api.js` already
maps HTTP status to Hebrew; cancel-specific codes need their own copy).

### Service worker (`#137`, after `#133` / PR #163)

`frontend/sw.js` precaches an allow-list (`SHELL_FILES`) and uses
`CACHE_VERSION` (currently `tzamot-shell-v1`). `#137` must:

- Add `./cancel.html` to `SHELL_FILES` **and** `HTML_FILES`.
- Add `./js/cancel.js` (and any new cancel CSS) to `SHELL_FILES`.
- Bump `CACHE_VERSION` (for example `tzamot-shell-v1` → `tzamot-shell-v2`).
- Leave lookup and cancel API calls on the network. Cross-origin API hosts
  and non-GET methods already bypass CacheStorage; do not add those URLs to
  the shell list.

See [Frontend → Service worker](architecture/frontend.md#service-worker-133).

### Consequences

- `#136` can implement token issue, hash storage, both lookups, and
  `DELETE /appointments/{id}` without waiting on another product choice.
- `#137` can build confirmation-link + `cancel.html` against that contract.
- Confirmation must show and copy the link; losing it is recoverable via
  phone + last name.
- Tokens in the cancel **page** URL can leak through screenshots or shared
  browser history. Acceptable for MVP salon bookings; hashing at rest still
  protects a database dump.
- Phone + last name is weaker than OTP. Rate limits, generic errors, and
  masked logs are the MVP controls.

### Alternatives considered

- **Token only** — rejected: no SMS/email in the MVP, so a lost link would
  force a phone call to the owner and defeat self-cancel.
- **Phone only** — rejected: weaker proof, easier enumeration, and it throws
  away the confirmation moment when a secret link is cheapest to show.
- **Phone + appointment date** instead of last name — workable, but last name
  is already required, typed at booking, and does not need a date picker on
  the cancel form. `#136` should use last name.
- **Raw token column** — rejected in favour of SHA-256 + unique index.

### Implementation defaults (not blockers)

`#136` may proceed with the defaults above: `token_urlsafe(32)`, SHA-256 hex,
`X-Cancel-Token` header, phone + last name body, 204 / 404 / 409 / 422 / 429,
rate limit 20 / 15 min / IP, no historical token backfill. `#137` may proceed
with `cancel.html`. Revisit this ADR only by superseding it.

**Revisit when:** the product can send SMS or WhatsApp (then add OTP on the
fallback path), or cancel links start leaking in support channels often
enough to justify shorter-lived tokens.

---

## Pending decisions

| Topic | Options | Owner | Target |
|---|---|---|---|
| Domain name | `*.co.il` registrar | Team lead | Before Sprint 4 |
| ~~Slot granularity~~ | **15** / 30 min | | **15** — [ADR-013](#adr-013-slot-step-of-15-minutes) |
| ~~Client cancellation lookup~~ | Token link vs phone lookup | Both | **Hybrid** — [ADR-014](#adr-014-hybrid-client-cancellation-lookup) |
