# Sprint 3 — The Booking Engine

**Team:** both developers.
**Goal:** implement the dynamic time-blocking algorithm and build the client-facing
booking flow. This is the **core complexity** of the product.
**Budget:** still local-only; no VPS or domain yet.

**Status:** complete. Milestone
[Sprint 3 — Booking Engine](https://github.com/hthr240/tzamot/milestone/3)
is closed. Engine stories #83–#86 and tasks #87–#96, plus closeout #107–#111,
are done on `main`.

Parent stories: slots (#83), booking (#84), admin schedule (#85), client UI (#86).
Track historical work in the milestone and
[Project](https://github.com/users/hthr240/projects/3).

## Checklist

### Backend — the algorithm

- [x] Core function: given a date and service, windows, and appointments, return only start times that fit `duration_minutes` — #88; `app/services/slots.py`
- [x] Decide `SLOT_STEP_MINUTES` (**30**) — #87; [ADR-012](../decisions.md#adr-012-slot-step-of-30-minutes) *(superseded)*
- [x] Switch default step to **15** minutes — #107; [ADR-013](../decisions.md#adr-013-slot-step-of-15-minutes)
- [x] Exclude past times for today (and past dates → `[]`) — #88
- [x] `GET /slots?service_id=&date=` — #89; sorted `HH:MM` list; missing/disabled → 404; past dates → `[]`

### Backend — Booking API

- [x] `POST /appointments`: **re-validate the slot inside a transaction**; save client name, phone, service, start, computed end — #90
- [x] Return `409 Conflict` with stable code `slot_taken` when the slot is taken — #90
- [x] Optional hardening: PostgreSQL exclusion constraint — #91; [Data model](../architecture/data-model.md#the-no-overlap-guarantee)
- [x] Enforce Israeli mobile phone (`05` + 10 digits) on API + client — #108
- [ ] Admin manual booking UI *(deferred — same `POST /appointments`; polish if needed in Sprint 4)*
- [x] `GET /admin/appointments?from=&to=` for the schedule views; `DELETE /admin/appointments/{id}` — #92
- [x] **Logging:** `booking.started`, `appointment.created`, `booking.conflict`, `appointment.cancelled_by_admin`

### Frontend — client flow

- [x] Landing page listing all active services (name, price, duration) — #93
- [x] Simple calendar / date picker — #93
- [x] Fetch and display slots dynamically for the chosen service + date — #93
- [x] Booking form (full name, phone) and success confirmation screen — #93
- [x] Handle `409` gracefully: refresh slots and show a friendly message — #94
- [x] Wire admin schedule views to real appointments — #95
- [x] Clear **Back** on every booking step — #109
- [x] Admin shell opens on **Settings** by default — #110

### Automated testing

- [x] Integration tests for the time-blocking algorithm covering **every item** in the [edge-case list](../architecture/booking-algorithm.md#edge-cases-the-tests-must-cover) — #88
- [x] Concurrency test: two bookings for the same slot → exactly one succeeds — #96
- [x] Freeze time in tests for deterministic "today" — #96 (`freeze_jerusalem` in `conftest.py`)

### Closeout

- [x] Smoke demo + roadmap sync + close milestone — #111

## Execution order

Engine sequence (#87–#96) and closeout (#107–#111) are complete.

| Order | Issue | Work | Depends on |
|---|---|---|---|
| 11 | #107 | `SLOT_STEP_MINUTES` → **15** (ADR update) | — |
| 12 | #108 | Phone validation `05` + 10 digits | — |
| 13 | #109 | Booking flow Back on every step | — |
| 14 | #110 | Admin opens on Settings | — |
| 15 | #111 | Sprint 3 close-out (demo, docs, close milestone) | #107–#110 |

Historical engine order: #87 → #96 (see git / closed issues).

Parent stories (engine):

1. **#83 Slots** — tasks #87–#89
2. **#84 Booking** — tasks #90, #91, #96
3. **#85 Admin schedule** — tasks #92, #95
4. **#86 Client booking UI** — tasks #93, #94

## Definition of done

1. A client can book a real appointment from a phone in under a minute
2. `pytest` proves no overlapping appointment can be created
3. The owner sees the booking in her daily view immediately
4. Closeout items #107–#111 are done and milestone 3 is closed

## Demo script

Verified locally against a running API (#111):

1. Seed a day with 09:00–13:00 availability and a 10:00–11:00 booking
2. Pick a 90-minute service → only valid starts for the **current** slot step (15) are offered (starts that would overlap 10:00–11:00 are excluded)
3. Book the first free start twice concurrently → one **201**, the other **409** `slot_taken`
4. Owner lists יומן for that day and soft-cancels a booking

Automated coverage: `tests/test_booking_api.py`, `tests/test_booking_concurrency.py`, `tests/test_admin_appointments.py`.

## Open decisions

| Question | Options | Target |
|---|---|---|
| ~~Slot step~~ | **15** minutes | Done — #107; [ADR-013](../decisions.md#adr-013-slot-step-of-15-minutes) |
| ~~Phone normalisation~~ | local `05` + 10 digits | Done — #108 |
| Admin manual book UI | Reuse client form vs separate admin form | Sprint 4 if needed |
| Split first/last name | Two fields | Sprint 4 #119 |

## After Sprint 3

UX polish requested by the owner (theme, admin redesigns, week day list, etc.) lives in
[Sprint 4](sprint-4.md#admin-client-ux-polish) under story #112. Start at the
[polish execution order](sprint-4.md#polish-execution-order) (#113 onward) and the
[Work queue](https://github.com/users/hthr240/projects/3/views/5).
