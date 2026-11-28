# Sprint 4 — PWA, Polish & Production Launch

**Team:** both developers.
**Goal:** upgrade the website to a native-feeling mobile app, finalise edge-case features, and deploy to the live servers.

!!! warning "Spending starts only after MVP readiness"
    Finish and test the local MVP before provisioning a VPS or buying a domain.
    Production automation and secrets are deferred here from Sprint 1; the
    production architecture is a design, not an already running environment.
    [Sprint 3](sprint-3.md) (booking engine) is complete — start polish from #113.

**Status:** active — polish backlog #112–#120 is the Work queue entry point; PWA /
cancel / deploy still unranked until after polish or in parallel by agreement.
Milestone [Sprint 4 — PWA & Launch](https://github.com/hthr240/tzamot/milestone/4).

## Checklist

### Admin & client UX polish {#admin-client-ux-polish}

Owner feedback after the booking engine. Parent story: **#112**.

- [ ] Elegant purple and pink theme (client + admin) — #113
- [ ] Services: list + expandable add + search — #114
- [ ] Availability: clean dates + click start/end — #115
- [ ] Schedule יומן: day slots with occupied vs free — #116
- [ ] Friendlier Settings panel — #117
- [ ] Client date step: current week as day list — #118
- [ ] Split name into first + last (both required) — #119
- [ ] Consistent Back across admin and client — #120

### PWA transformation

- [ ] `manifest.json` — app name, `lang: he`, `dir: rtl`, theme colours, home-screen icons, `display: standalone`
- [ ] Basic service worker so browsers prompt **"Add to Home Screen"**; cache the app shell only, never API responses — see [Frontend → PWA](../architecture/frontend.md#pwa-requirements-sprint-4)
- [ ] Test install on iOS Safari and Android Chrome

### Client self-cancellation

- [ ] Choose lookup mechanism: link in confirmation (token) vs. "find my appointment" by phone
- [ ] `DELETE /appointments/{id}` — **blocked if less than 24 hours** before start — see [Business rules](../product/business-rules.md#24-hour-cancellation-rule)
- [ ] Cancellation frees the slot immediately
- [ ] **Logging:** `appointment.cancelled`, `cancellation.refused`
- [ ] Tests: exactly 24 h, 23 h 59 m, 25 h; timezone edge around DST

### UI/UX polish (launch QA)

- [ ] Loading spinners during every API call *(mostly landed; re-check after theme)*
- [ ] User-friendly Hebrew error messages — e.g. *"This time slot was just taken, please choose another"*
- [ ] Empty states (no services, no slots on this day)
- [ ] Final RTL / mobile QA pass on real devices

## Polish execution order

| Order | Issue | Work | Depends on |
|---|---|---|---|
| 1 | #113 | Purple/pink theme tokens | Sprint 3 closed |
| 2 | #114 | Services list + plus + search | #113 helpful |
| 3 | #115 | Availability UX redesign | #113 helpful |
| 4 | #116 | יומן free vs occupied slots | #113 helpful |
| 5 | #117 | Friendlier Settings | #113 |
| 6 | #118 | Client week day list | — |
| 7 | #119 | First + last name fields | — |
| 8 | #120 | Consistent Back navigation | #114, #115 helpful |

Then continue with self-cancellation, PWA, and deployment checklists below.

### Deployment — the launch

- [ ] Confirm local MVP readiness and explicitly approve hosting/domain expenditure
- [ ] `.github/workflows/deploy.yml`: build image → push to GHCR → approval → SSH deploy — see [CI/CD](../architecture/cicd.md)
- [ ] GitHub Environment `production`, with reviewer approval where supported by the repository plan, and deployment secrets
- [ ] Connect the repository to **Cloudflare Pages** for automatic frontend deployments
- [ ] Provision the **Hetzner VPS** (CX22), harden SSH, install Docker
- [ ] `docker-compose.prod.yml` with **Caddy** (reverse proxy) + **FastAPI** + **PostgreSQL** (persistent volume) — see [Deployment](../architecture/deployment.md)
- [ ] `Caddyfile` for `api.<domain>`
- [ ] Production `.env` on the VPS; `CORS_ORIGINS` set to the production frontend
- [ ] Run migrations on deploy
- [ ] Point DNS: root → Cloudflare Pages, `api` → VPS; verify SSL on both
- [ ] Smoke-test a full booking + cancellation from a phone in production
- [ ] Hand the owner her admin URL and walk her through it

### Operations minimum (added)

- [ ] Docker log rotation in `docker-compose.prod.yml`
- [ ] Nightly `pg_dump` backup — see [Deployment → Operations](../architecture/deployment.md#operations)
- [ ] Uptime monitor on `/health`

## Definition of done — MVP launched

- [ ] The owner has configured real services and hours in production
- [ ] At least one real client has booked through the app
- [ ] All [success criteria](../product/index.md#success-criteria-for-the-mvp) are met

## After launch

Collect feedback for two weeks, then plan Phase 2 from [Out of scope](../product/out-of-scope.md): reminders first (biggest no-show impact), then payments.
