# Booking Algorithm

The core of the product: given a **date** and a **service**, return every start time at which the service fits. This is "Sprint 3: Core Complexity".

## Inputs & output

| | |
|---|---|
| **Input** | `date` (local, Asia/Jerusalem), `service_id` |
| **Reads** | `availability` rows for `date`; `appointments` with `status = booked` overlapping `date`; `services.duration_minutes` |
| **Output** | Sorted list of valid start times (e.g. `["09:00", "09:30", "11:00"]`) |
| **Parameter** | `SLOT_STEP_MINUTES` — granularity of candidate starts (**30**; [ADR-012](../decisions.md#adr-012-slot-step-of-30-minutes)) |

## Algorithm

```mermaid
flowchart TD
    A[Load service.duration_minutes] --> B[Load availability windows for date]
    B --> C[Load booked appointments for date]
    C --> D[For each window: generate candidate starts<br/>every SLOT_STEP from window.start<br/>while start + duration ≤ window.end]
    D --> E{Candidate overlaps<br/>any appointment?}
    E -- yes --> F[discard]
    E -- no --> G[keep]
    G --> H[Filter out candidates in the past<br/>if date is today]
    H --> I[Return sorted list]
```

### Pseudocode

```python
def available_slots(date, service, windows, appointments, step=30):
    duration = timedelta(minutes=service.duration_minutes)
    busy = [(a.starts_at, a.ends_at) for a in appointments if a.status == "booked"]
    slots = []

    for w in windows:                      # each availability window on `date`
        t = w.start
        while t + duration <= w.end:       # must fit entirely inside the window
            candidate = (t, t + duration)
            if not any(overlaps(candidate, b) for b in busy):
                slots.append(t)
            t += timedelta(minutes=step)

    now = current_time_in_business_tz()
    return sorted(t for t in slots if t > now)


def overlaps(a, b):
    # half-open intervals: touching edges do NOT overlap
    return a[0] < b[1] and b[0] < a[1]
```

## Edge cases the tests must cover

Covered by `backend/tests/test_slots.py` (#88) and `backend/tests/test_slots_api.py` (#89).

- [x] Empty day (no availability) → `[]`
- [x] Service longer than the window → `[]`
- [x] Service exactly equal to the window → one slot at `window.start`
- [x] Back-to-back appointments: a slot ending exactly when another starts **is valid**
- [x] Split shift: candidates never span the gap between windows
- [x] Cancelled appointments do not block
- [x] Disabled service → `InactiveServiceError` / HTTP **404** on `GET /slots`
- [x] Today's date: past times are excluded
- [x] Date in the past → `[]`
- [x] Appointment that starts before the window and ends inside it (admin manual booking at odd time) still blocks correctly

Worked examples with tables are in [Business rules → Dynamic time blocking](../product/business-rules.md#dynamic-time-blocking).

## Booking: the second check

The slot list is a **snapshot**. Between the client seeing it and tapping "Book", someone else may have booked. The booking endpoint therefore:

```mermaid
sequenceDiagram
    participant API
    participant DB
    API->>DB: BEGIN
    API->>DB: SELECT booked appointments overlapping [start, start+duration)
    alt none
        API->>DB: INSERT appointment
        API->>DB: COMMIT
        API-->>API: log "appointment created"
    else conflict
        API->>DB: ROLLBACK
        API-->>API: log WARNING "attempted to book an already taken slot"
        Note right of API: respond 409 Conflict
    end
```

- Runs inside **one transaction**.
- Re-validates that `start` is a valid slot (inside a window, not overlapping, not in the past) — not just "not overlapping".
- Optional hardening: the PostgreSQL exclusion constraint described in [Data model](data-model.md#the-no-overlap-guarantee) makes even a concurrent `INSERT` fail safely.

## Performance

For one business with a handful of appointments per day, the naive O(windows × candidates × appointments) approach is more than fast enough. Index `appointments.starts_at` and `availability.date`; do not optimise further for the MVP.

## Concurrency & frozen time in tests

- **Race:** `backend/tests/test_booking_concurrency.py` fires two parallel `POST /appointments` for the same slot and expects statuses `[201, 409]` (app re-check, exclusion constraint, or deadlock victim → `slot_taken`).
- **CI:** included in the normal backend job (`uv run pytest -v`); no extra workflow step.
- **Local:** from `backend/`, `uv run pytest tests/test_booking_concurrency.py -q`.
- **Clock:** shared helper `freeze_jerusalem` / `frozen_jerusalem` in `tests/conftest.py` freezes wall time for today/past filtering.
