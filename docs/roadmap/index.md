# MVP Roadmap

!!! abstract "Source"
    Living version of the original **MVP Development Plan**. Each sprint page has a checklist — tick items as they merge and keep this in sync with the Kanban board.

Four sprints from an empty repository to a production launch. Sprint 1 is done **solo by the team lead** so the second developer can clone and start writing business logic on day one.

These are GitHub milestones with goals, not fixed two-week timeboxes; no due
dates are set yet. Build and test the MVP locally before buying a VPS or domain.
Production provisioning is a launch-stage decision in Sprint 4.

```mermaid
flowchart LR
    S1["<b>Sprint 1</b><br/>Foundation & Local Dev<br/><i>team lead, solo</i>"]
    S2["<b>Sprint 2</b><br/>Admin Core<br/><i>2nd developer joins</i>"]
    S3["<b>Sprint 3</b><br/>Booking Engine<br/><i>core complexity</i>"]
    S4["<b>Sprint 4</b><br/>PWA, Polish & Launch<br/><i>production</i>"]
    S1 --> S2 --> S3 --> S4
```

| Sprint | Goal | Key deliverables | Page |
|---|---|---|---|
| **1 — Foundation & Local Dev** | Run and test backend + DB + frontend locally, without paid infrastructure | Board + templates + solo branch protection · local Postgres · FastAPI + frontend shell · logging · models + Alembic + seed data · CI · local launcher | [Sprint 1](sprint-1.md) |
| **2 — Admin Core** | Owner can configure services and working hours | Services CRUD API · Availability API · mobile-first admin UI | [Sprint 2](sprint-2.md) |
| **3 — Booking Engine** | Clients can book; double-booking is impossible | Slot algorithm · booking endpoint with re-validation · client flow UI · integration tests | [Sprint 3](sprint-3.md) |
| **4 — PWA & Launch** | Launch only after local MVP readiness | PWA + cancellation + polish · production deployment workflow/environment · production Compose + Caddy · hosting + domain/DNS | [Sprint 4](sprint-4.md) |

## Progress

| Sprint | Status |
|---|---|
| Sprint 1 | :white_check_mark: Complete — local backend, DB, frontend shell, logging, schema/seed, and CI are on `main`; milestone closed |
| Sprint 2 | :white_check_mark: Complete — services + availability APIs and phone admin UI on `main`; milestone closed (#58–#61) |
| Sprint 3 | :white_check_mark: Complete — slots, booking, client flow, closeout #107–#111 on `main`; milestone closed |
| Sprint 4 | :hourglass_flowing_sand: Active — stories #112 polish, #128 PWA, #129 cancel, #130 QA, #131 production; start Work queue at #113 |

## Dependencies between sprints

```mermaid
flowchart LR
    S1[Sprint 1<br/>models · migrations · CI · logging] --> S2[Sprint 2<br/>services + availability APIs/UI]
    S2 --> S3[Sprint 3<br/>slots + booking]
    S3 --> S4[Sprint 4<br/>cancel · PWA · deploy]
    S1 -. "infra decisions:<br/>envs · CI/CD · repo layout" .-> S4
```

The **infra decisions** (environments, CI/CD, project structure) were made in Sprint 1 and are recorded in the [Decision log](../decisions.md); they pay off in Sprint 4.

## Post-MVP backlog

Not scheduled; revisit after launch feedback.

- Staging environment — plan in [Environments → Adding staging later](../architecture/environments.md#adding-staging-later)
- Automated reminders, payments, CRM, gallery — [Out of scope](../product/out-of-scope.md)
- Centralised log shipping and metrics
