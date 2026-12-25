# Data Model

!!! success "Models and baseline migration"
    SQLAlchemy models in `backend/app/models/` match the tables below. The
    baseline Alembic revision creates them in PostgreSQL via
    `uv run alembic upgrade head`. Model unit tests may still use
    `Base.metadata.create_all` on `tzamot_test`.

## Entity-relationship diagram

```mermaid
erDiagram
    SERVICE ||--o{ APPOINTMENT : "is booked as"

    SERVICE {
        int id PK
        string name
        int duration_minutes
        numeric price
        bool is_active
        timestamptz created_at
        timestamptz updated_at
    }

    WEEKLY_HOURS {
        int id PK
        int weekday
        time start_time
        time end_time
    }

    AVAILABILITY_DAY ||--o{ AVAILABILITY : "has windows"
    AVAILABILITY_DAY {
        date date PK
        bool confirmed
        timestamptz created_at
        timestamptz updated_at
    }

    AVAILABILITY {
        int id PK
        date date FK
        time start_time
        time end_time
        timestamptz created_at
    }

    APPOINTMENT {
        int id PK
        int service_id FK
        string client_first_name
        string client_last_name
        string client_name
        string client_phone
        timestamptz starts_at
        timestamptz ends_at
        string status
        string cancel_token_hash
        timestamptz created_at
        timestamptz cancelled_at
    }
```

`WEEKLY_HOURS` is the default week. `AVAILABILITY_DAY` is one generated date, and `AVAILABILITY` is a concrete window on that date. Slots are computed from `AVAILABILITY` minus booked `APPOINTMENT` rows. See [ADR-008](../decisions.md#adr-008-materialised-weekly-working-hours).

## Tables

### `services`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | serial | PK | |
| `name` | varchar | not null | Shown to clients (Hebrew) |
| `duration_minutes` | int | not null, `> 0` | **Drives slot calculation** |
| `price` | numeric(10,2) | not null, `>= 0` | ILS; payment on-site |
| `is_active` | bool | not null, default `true` | Disabled services are hidden, never deleted |
| `created_at` / `updated_at` | timestamptz | | |

### `weekly_hours`

The default week. Editing it does not change a date she has already confirmed.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | serial | PK | |
| `weekday` | smallint | not null, `0–6` | `0` Sunday through `6` Saturday |
| `start_time` | time | not null | |
| `end_time` | time | not null, `> start_time` | |

- Several rows on the same weekday = **split shift** in the template.
- No row for a weekday = that weekday is closed in the template.

### `availability_days`

One row for each date the generator has created from the template.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `date` | date | PK | |
| `confirmed` | bool | not null, default `false` | `true` after she verifies or edits that date |
| `created_at` / `updated_at` | timestamptz | | |

A generator copies `weekly_hours` onto upcoming dates. Sprint 2 chooses how many weeks ahead to keep. The next week is always generated so she can verify it. Verifying a week sets `confirmed` and leaves the windows unchanged. Changing the template rebuilds windows only where `confirmed` is false.

### `availability`

The windows clients can book. The slot algorithm reads this table and does not consult the template.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | serial | PK | |
| `date` | date | FK → `availability_days.date`, not null, indexed | |
| `start_time` | time | not null | |
| `end_time` | time | not null, `> start_time` | |
| `created_at` | timestamptz | | |

- Several rows on the same date = **split shift**.
- A confirmed date with no rows = closed.
- Blocking hours replaces that date's windows and sets `availability_days.confirmed`. The template and other dates stay as they are.

### `appointments`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | serial | PK | |
| `service_id` | int | FK → `services.id`, not null | Keeps history even if the service is disabled |
| `client_first_name` | varchar(100) | not null | Required given name; API trims and rejects blank values |
| `client_last_name` | varchar(100) | not null | Required family name; API trims and rejects blank values |
| `client_name` | varchar(255) | not null | Display name for confirmation and יומן: `"{first} {last}"` on new bookings. Existing rows keep their original label after the split-name migration. |
| `client_phone` | varchar | not null, indexed | Israeli mobile `05XXXXXXXX` (exactly 10 digits); API rejects other shapes with 422 |
| `starts_at` | timestamptz | not null, indexed | |
| `ends_at` | timestamptz | not null | `= starts_at + service.duration_minutes` at booking time |
| `status` | enum | `booked` · `cancelled` | Soft-cancel; never delete |
| `cancel_token_hash` | varchar(64) | unique, nullable, indexed | SHA-256 hex of the client cancel token ([ADR-014](../decisions.md#adr-014-hybrid-client-cancellation-lookup)). Added in `#136` after Alembic head `c119e5f6a7b8`. `NULL` on legacy rows; those still cancel via phone + last name. Raw token is returned only on `POST /appointments`. |
| `created_at` | timestamptz | | |
| `cancelled_at` | timestamptz | nullable | |

#### The no-overlap guarantee

The application layer re-validates the slot inside a transaction. For defence in depth, PostgreSQL can also enforce it with an **exclusion constraint** on a time range (requires the `btree_gist` extension):

```sql
ALTER TABLE appointments
  ADD CONSTRAINT no_overlapping_appointments
  EXCLUDE USING gist (
    tstzrange(starts_at, ends_at) WITH &&
  ) WHERE (status = 'booked');
```

With this in place a race between two clients results in a constraint violation → the API returns `409 Conflict` (`code: slot_taken`). Landed in #91 (`no_overlapping_appointments` via Alembic + `btree_gist`).

## Conventions

- Store all timestamps as `timestamptz` in **UTC**; convert to `Asia/Jerusalem` at the API boundary.
- Soft-delete (`is_active`, `status = cancelled`) instead of hard-delete.
- Every schema change ships as an **Alembic migration** in the same PR as the model change.

## Seed data (CI & local)

`scripts/seed_test_db.py` replaces the domain tables with a fixed dataset (anchor Sunday 1 November 2026) so local setup and CI share the same rows:

- 5 predefined services with varied durations (30 – 240 min)
- 2 weeks of availability, including at least one split-shift day and one closed day
- A handful of booked appointments, including back-to-back ones and one cancelled, each with first name, last name, and the combined display `client_name`

See [CI pipeline](../development/ci-pipeline.md#database-seeding).
