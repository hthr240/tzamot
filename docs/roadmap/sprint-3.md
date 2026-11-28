# Sprint 3 — The Booking Engine

**Team:** both developers.
**Goal:** implement the dynamic time-blocking algorithm and build the client-facing
booking flow. This is the **core complexity** of the product.
**Budget:** still local-only; no VPS or domain yet.

**Status:** planning. Milestone
[Sprint 3 — Booking Engine](https://github.com/hthr240/tzamot/milestone/3).
Create ranked task issues from the queue below before coding starts at the first
backend algorithm ticket.

Track work in the milestone and
[Project](https://github.com/users/hthr240/projects/3).

## Checklist

### Backend — the algorithm

- [ ] Core function: given a date and service id, load availability for the date, subtract all booked appointments, return only start times that fit `duration_minutes` — see [Booking algorithm](../architecture/booking-algorithm.md)
- [ ] Decide `SLOT_STEP_MINUTES` (proposed 30) — record in decisions / settings
- [ ] Exclude past times for today
- [ ] `GET /slots?service_id=&date=`

### Backend — Booking API

- [ ] `POST /appointments`: **re-validate the slot inside a transaction** to prevent race conditions; save client name, phone, service, start, computed end
- [ ] Return `409 Conflict` with a stable error code when the slot is taken
- [ ] Optional hardening: PostgreSQL exclusion constraint — see [Data model](../architecture/data-model.md#the-no-overlap-guarantee)
- [ ] Admin manual booking uses the same endpoint/validation
- [ ] `GET /admin/appointments?from=&to=` for the schedule views; `DELETE /admin/appointments/{id}`
- [ ] **Logging:** `booking.started`, `appointment.created`, `booking.conflict`, `appointment.cancelled_by_admin`

### Frontend — client flow

- [ ] Landing page listing all active services (name, price, duration)
- [ ] Simple calendar / date picker
- [ ] Fetch and display slots dynamically for the chosen service + date
- [ ] Booking form (full name, phone) and success confirmation screen
- [ ] Handle `409` gracefully: refresh slots and show a friendly message
- [ ] Wire admin schedule views to real appointments

### Automated testing

- [ ] Integration tests for the time-blocking algorithm covering **every item** in the [edge-case list](../architecture/booking-algorithm.md#edge-cases-the-tests-must-cover)
- [ ] Concurrency test: two bookings for the same slot → exactly one succeeds
- [ ] Freeze time in tests for deterministic "today"

## Proposed execution order

Rank these as GitHub tasks under Sprint 3 (numbers assigned when issues are created).
Respect prerequisites: algorithm before `/slots`, `/slots` before booking UI, booking
API before concurrency tests and admin schedule wiring.

| Order | Work | Depends on |
|---|---|---|
| 1 | Decide `SLOT_STEP_MINUTES` (ADR/settings; proposed 30) | — |
| 2 | Pure slot algorithm + edge-case unit/integration tests | 1 |
| 3 | `GET /slots?service_id=&date=` (+ past-time filter for today) | 2 |
| 4 | `POST /appointments` with transactional re-validation + `409` | 3 |
| 5 | Optional Postgres exclusion constraint | 4 |
| 6 | `GET/DELETE /admin/appointments` + cancel-by-admin logging | 4 |
| 7 | Client UI: services list → date → slots → form → confirmation | 3, 4 |
| 8 | Client `409` handling (refresh slots + Hebrew message) | 7 |
| 9 | Wire admin יומן to live appointments | 6 |
| 10 | Concurrency test (two bookings, one wins) + frozen-time harness | 4 |

Suggested parent stories:

1. **Slots** — clients (and admin) can list valid start times for a service+date
2. **Booking** — clients can create appointments without double-booking
3. **Admin schedule** — owner sees and can cancel appointments from the phone UI
4. **Client booking UI** — phone flow from service pick to confirmation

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
| Slot step | 15 vs **30** minutes (proposed) | First Sprint 3 task |
| Phone normalisation | E.164 vs local `05…` storage | Booking API task |
| Admin manual book UI | Reuse client form vs separate admin form | After booking API |
