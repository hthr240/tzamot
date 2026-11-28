# Sprint 3 — The Booking Engine

**Team:** both developers.
**Goal:** implement the dynamic time-blocking algorithm and build the client-facing
booking flow. This is the **core complexity** of the product.
**Budget:** still local-only; no VPS or domain yet.

**Status:** backlog ranked — coding starts at #87. Milestone
[Sprint 3 — Booking Engine](https://github.com/hthr240/tzamot/milestone/3).

Parent stories: slots (#83), booking (#84), admin schedule (#85), client UI (#86).
Track work in the milestone and
[Project](https://github.com/users/hthr240/projects/3).

## Checklist

### Backend — the algorithm

- [x] Core function: given a date and service, windows, and appointments, return only start times that fit `duration_minutes` — #88; `app/services/slots.py`
- [x] Decide `SLOT_STEP_MINUTES` (**30**) — #87; [ADR-012](../decisions.md#adr-012-slot-step-of-30-minutes)
- [x] Exclude past times for today (and past dates → `[]`) — #88
- [x] `GET /slots?service_id=&date=` — #89; sorted `HH:MM` list; missing/disabled → 404; past dates → `[]`

### Backend — Booking API

- [x] `POST /appointments`: **re-validate the slot inside a transaction**; save client name, phone, service, start, computed end — #90
- [x] Return `409 Conflict` with stable code `slot_taken` when the slot is taken — #90
- [x] Optional hardening: PostgreSQL exclusion constraint — #91; [Data model](../architecture/data-model.md#the-no-overlap-guarantee)
- [ ] Admin manual booking uses the same endpoint/validation *(same `POST /appointments`)*
- [x] `GET /admin/appointments?from=&to=` for the schedule views; `DELETE /admin/appointments/{id}` — #92
- [x] **Logging:** `booking.started`, `appointment.created`, `booking.conflict`, `appointment.cancelled_by_admin`

### Frontend — client flow

- [x] Landing page listing all active services (name, price, duration) — #93
- [x] Simple calendar / date picker — #93
- [x] Fetch and display slots dynamically for the chosen service + date — #93
- [x] Booking form (full name, phone) and success confirmation screen — #93
- [x] Handle `409` gracefully: refresh slots and show a friendly message — #94
- [x] Wire admin schedule views to real appointments — #95

### Automated testing

- [x] Integration tests for the time-blocking algorithm covering **every item** in the [edge-case list](../architecture/booking-algorithm.md#edge-cases-the-tests-must-cover) — #88
- [x] Concurrency test: two bookings for the same slot → exactly one succeeds — #96
- [x] Freeze time in tests for deterministic "today" — #96 (`freeze_jerusalem` in `conftest.py`)

## Execution order

Respect prerequisites: algorithm before `/slots`, `/slots` before booking UI, booking
API before concurrency tests and admin schedule wiring.

| Order | Issue | Work | Depends on |
|---|---|---|---|
| 1 | #87 | Decide `SLOT_STEP_MINUTES` (**30**, ADR-012) | — |
| 2 | #88 | Slot algorithm + edge-case tests | #87 |
| 3 | #89 | `GET /slots?service_id=&date=` | #88 |
| 4 | #90 | `POST /appointments` + transactional `409` | #89 |
| 5 | #91 | Optional Postgres exclusion constraint | #90 |
| 6 | #92 | `GET/DELETE /admin/appointments` | #90 |
| 7 | #93 | Client booking UI | #89, #90 |
| 8 | #94 | Client `409` handling | #93 |
| 9 | #95 | Wire admin יומן to live appointments | #92 |
| 10 | #96 | Concurrency test + frozen-time harness | #90 |

Parent stories:

1. **#83 Slots** — tasks #87–#89
2. **#84 Booking** — tasks #90, #91, #96
3. **#85 Admin schedule** — tasks #92, #95
4. **#86 Client booking UI** — tasks #93, #94

## Definition of done

1. A client can book a real appointment from a phone in under a minute
2. `pytest` proves no overlapping appointment can be created
3. The owner sees the booking in her daily view immediately

## Demo script

1. Seed a day with 09:00–13:00 availability and a 10:00–11:00 booking
2. Pick a 90-minute service → only 11:00 and 11:30 are offered
3. Book 11:00 on two phones simultaneously → one succeeds, the other sees "slot just taken"

## Open decisions

| Question | Options | Target |
|---|---|---|
| ~~Slot step~~ | **30** minutes | Done — [ADR-012](../decisions.md#adr-012-slot-step-of-30-minutes) |
| Phone normalisation | E.164 vs local `05…` storage | Still open — MVP stores submitted local phone as-is (#90) |
| Admin manual book UI | Reuse client form vs separate admin form | After booking API |
