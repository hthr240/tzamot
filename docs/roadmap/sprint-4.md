# Sprint 4 — PWA, Polish & Production Launch

**Team:** both developers.
**Goal:** make the local booking engine **launch-ready** — owner-approved UX,
installable PWA, client self-cancel (≥ 24 h), then put it on real hosting with
HTTPS so clients book from WhatsApp and the owner runs the day from her phone.

!!! warning "Spending starts only after explicit approval"
    Finish and test the local MVP before provisioning a VPS or buying a domain.
    Production automation and secrets were designed in Sprint 1; they are not
    live yet. Story **#131** / task **#141** is the go/no-go spend gate.
    [Sprint 3](sprint-3.md) (booking engine) is complete.

**Status:** active — five parent stories under milestone
[Sprint 4 — PWA & Launch](https://github.com/hthr240/tzamot/milestone/4).
Start on the [Work queue](https://github.com/users/hthr240/projects/3/views/5)
at execution order **1** (#113).

## Scope and goal

| In scope | Out of scope (Phase 2+) |
|---|---|
| Owner UX polish (theme, token chip + blur, home/Start, progress, admin panels, week/name/Back) | Payments, reminders, CRM, gallery |
| Installable Hebrew RTL PWA (manifest + shell SW) | Native App Store apps |
| Client self-cancellation with 24 h rule | SMS/WhatsApp automated sends |
| Launch QA (loading, errors, empty states, device pass) | Staging environment (optional later) |
| Production: Pages + Hetzner + Caddy + DNS + minimal ops | Multi-tenant / second business |

**Done means:** [MVP success criteria](../product/index.md#success-criteria-for-the-mvp)
are met in production — including installability, client cancel ≥ 24 h, and a
real booking.

## Parent stories

```mermaid
flowchart TB
    S112["#112 UX polish<br/>owner feedback"]
    S128["#128 PWA<br/>installable shell"]
    S129["#129 Self-cancel<br/>≥ 24h"]
    S130["#130 Launch QA<br/>loading · errors · RTL"]
    S131["#131 Production<br/>Pages · Hetzner · Caddy"]
    S112 --> S130
    S128 --> S130
    S129 --> S130
    S112 --> S131
    S128 --> S131
    S129 --> S131
    S130 --> S131
```

Polish, PWA, and cancel can proceed **in parallel** after #113 (theme) when
staffing allows. Production (#131) waits on the spend gate and should follow a
working local MVP; ideally cancel + PWA are in before the phone smoke.

| Story | Outcome | Tasks |
|---|---|---|
| **#112** Admin & client UX polish | Brand + clearer admin/client flows from owner feedback | #113, #149–#151, #114–#116, #118–#120 (#117 superseded) |
| **#128** Installable PWA | Home-screen app, shell cached, API never cached | #132–#134 |
| **#129** Client self-cancellation | Lookup + `DELETE` + UI; 24 h rule | #135–#137 |
| **#130** Launch UX QA | Loading, Hebrew errors/empty states, device RTL pass | #138–#140 |
| **#131** Production launch | Spend OK → compose/CD/Pages/VPS/DNS/ops/smoke/handoff | #141–#146 |

## Checklist

### Admin & client UX polish {#admin-client-ux-polish}

Parent: **#112**.

- [x] Elegant purple and pink theme (client + admin) — #113
- [x] Admin token via **קוד ניהול** chip; blur UI until authenticated — #149 *(replaces Settings panel #117)*
- [x] Client home screen with centered Start before booking — #150
- [x] Booking progress bar across appointment steps — #151
- [x] Services: list + expandable add + search — #114
- [x] Availability: clean dates + click start/end — #115
- [x] Schedule יומן: day slots with occupied vs free — #116
- [ ] ~~Friendlier Settings panel~~ — #117 *(closed; superseded by #149)*
- [x] Client date step: current week as day list — #118
- [x] Split name into first + last (both required) — #119
- [x] Consistent Back across admin and client — #120

### PWA transformation {#pwa}

Parent: **#128**.

- [x] `manifest.json` — Hebrew `lang`/`dir`, icons, `display: standalone` — #132
- [x] Service worker caches **app shell only**, never API responses — #133
- [ ] Verify Add to Home Screen on iOS Safari and Android Chrome — #134 *(Android passed 29 Dec 2026; iOS pending)*

### Client self-cancellation {#self-cancellation}

Parent: **#129**. See [24-hour rule](../product/business-rules.md#24-hour-cancellation-rule).

- [x] Decide lookup: **hybrid** token link + phone/last-name fallback — #135; [ADR-014](../decisions.md#adr-014-hybrid-client-cancellation-lookup)
- [x] `DELETE /appointments/{id}` + token/phone lookup + logging + tests — #136 *(unblocked by #135)*
- [x] Client cancel UI (`cancel.html`, confirmation link, phone fallback) — #137

### Launch UX QA {#launch-qa}

Parent: **#130**.

- [x] Loading indicators after theme — #138
- [x] Hebrew errors + empty states — #139
- [ ] Final RTL / mobile QA on real devices — #140 *(emulated pass done; real-device pass pending)*

### Deployment — the launch {#deployment}

Parent: **#131**.

- [ ] Confirm local MVP readiness and approve hosting spend — #141
- [x] Production Compose + Caddyfile (+ log rotation) — #142
- [ ] `deploy.yml` + GHCR + `production` Environment — #143 *(workflow is in the repo; `production` Environment, secrets, and `DEPLOY_ENABLED` pending until launch)*
- [ ] Cloudflare Pages + production frontend API host — #144
- [ ] Provision Hetzner VPS and first bring-up — #145
- [ ] DNS, TLS, CORS, backup, uptime, smoke, owner handoff — #146

## Execution order {#polish-execution-order}

Ranked for the [Work queue](https://github.com/users/hthr240/projects/3/views/5).
Orders **1–11** are polish; **12+** continue through PWA, cancel, QA, and launch.
Ask before reordering; update this table and the project `Execution order` field
together.

| Order | Issue | Story | Work |
|---|---|---|---|
| 1 | #113 | #112 | Purple/pink theme tokens |
| 2 | #149 | #112 | Admin token via קוד ניהול + blur until auth |
| 3 | #150 | #112 | Client home + centered Start |
| 4 | #151 | #112 | Booking progress bar |
| 5 | #114 | #112 | Services list + plus + search |
| 6 | #115 | #112 | Availability UX redesign |
| 7 | #116 | #112 | יומן free vs occupied |
| 8 | #118 | #112 | Client week day list |
| 9 | #119 | #112 | First + last name |
| 10 | #120 | #112 | Consistent Back navigation |
| 11 | #132 | #128 | Web app manifest |
| 12 | #133 | #128 | Service worker (shell only) |
| 13 | #135 | #129 | Decide cancel lookup — **hybrid** ([ADR-014](../decisions.md#adr-014-hybrid-client-cancellation-lookup)) |
| 14 | #136 | #129 | Cancel API + 24 h tests (token + phone lookup) |
| 15 | #137 | #129 | Cancel UI (`cancel.html`, link + phone fallback) |
| 16 | #134 | #128 | PWA install device QA |
| 17 | #138 | #130 | Loading audit |
| 18 | #139 | #130 | Errors + empty states |
| 19 | #140 | #130 | RTL / mobile device QA |
| 20 | #141 | #131 | Readiness + spend approval |
| 21 | #142 | #131 | Prod Compose + Caddyfile |
| 22 | #143 | #131 | deploy.yml + Environment |
| 23 | #144 | #131 | Cloudflare Pages |
| 24 | #145 | #131 | Hetzner bring-up |
| 25 | #146 | #131 | DNS, smoke, ops, handoff |

~~#117~~ superseded by #149. Parallelism: after #113, later polish / PWA / cancel
can overlap across developers. Do not start #141 spend until the team agrees
local MVP is good enough to host.

## Definition of done — MVP launched

- [ ] The owner has configured real services and hours in production
- [ ] At least one real client has booked through the app
- [ ] A client can cancel ≥ 24 h ahead (or the refusal path is proven)
- [ ] The app is installable on iOS and Android home screens
- [ ] All [success criteria](../product/index.md#success-criteria-for-the-mvp) are met

## After launch

Collect feedback for two weeks, then plan Phase 2 from
[Out of scope](../product/out-of-scope.md): reminders first (biggest no-show
impact), then payments.
